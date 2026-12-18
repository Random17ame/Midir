package main

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

// Exercise the production writer and logger barrier without capture hardware.
func TestCoordinatedSaveKeepsQueuedEventsAndCoalesces(t *testing.T) {
	sm, err := NewSessionManager(t.TempDir(), false)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = sm.StartLiveSession(); err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	pub := &eventPublisher{ctx: ctx, sm: sm, aggregator: NewAggregator(), logCh: make(chan iEvent, 16)}
	prior := globalPub
	globalPub = pub
	defer func() { globalPub = prior }()
	done := make(chan struct{})
	go func() { pub.startLogger(); close(done) }()
	defer func() { cancel(); <-done }()
	generation := pub.recordingGeneration.Load()
	pub.logCh <- &eventEntityDeath{eventBase: eventBase{EventId: eventIdEntityDeath, At: time.Now().Unix(), Id: "987654321"}}
	saved, err := pub.manualSaveGeneration("Automatic fixture", generation)
	if err != nil {
		t.Fatal(err)
	}
	raw, err := os.ReadFile(filepath.Join(sm.logDirectory, saved.ID))
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(raw), `"Id":"987654321"`) {
		t.Fatal("queued event was not flushed before publication")
	}
	again, err := pub.manualSaveGeneration("Overlapping manual request", generation)
	if err != nil || again.ID != saved.ID {
		t.Fatalf("overlap did not return existing recording: %v, %v", again, err)
	}
	files, err := filepath.Glob(filepath.Join(sm.logDirectory, "session-*.ndjson"))
	if err != nil || len(files) != 1 {
		t.Fatalf("duplicate save: %v %v", files, err)
	}
	if sm.currentSession == nil || pub.recordingGeneration.Load() != generation+1 {
		t.Fatal("rollover not completed")
	}
}
