package main

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"testing"

	"github.com/Marcentus/Midir/internal/leaderboardapi"
)

func TestLeaderboardUpdateGate(t *testing.T) {
	sm := &SessionManager{currentSession: &Session{ID: liveSessionFilename}}
	pub := &eventPublisher{aggregator: NewAggregator()}
	if reason := leaderboardUpdateReason(pub, sm); reason != "" {
		t.Fatal(reason)
	}
	// Precombat use buffer, inherited conditions, and entity cache do not count.
	pub.preCombatUses = []*eventSkillUse{{}}
	pub.aggregator.playerConditionActive[1] = map[uint32]ActiveCondition{193: {}}
	if reason := leaderboardUpdateReason(pub, sm); reason != "" {
		t.Fatal(reason)
	}
	pub.aggregator.encounterStartTime = 1790000000
	if reason := leaderboardUpdateReason(pub, sm); reason == "" {
		t.Fatal("unsaved encounter accepted")
	}
	pub.aggregator.Clear()
	if reason := leaderboardUpdateReason(pub, sm); reason != "" {
		t.Fatal(reason)
	}
	sm.mu.Lock()
	if reason := leaderboardUpdateReason(pub, sm); reason == "" {
		t.Fatal("save transition accepted")
	}
	sm.mu.Unlock()
	sm.currentSession = nil
	if reason := leaderboardUpdateReason(pub, sm); reason == "" {
		t.Fatal("unready live session accepted")
	}
}

// Compare the lightweight adapter with the actual saved-session list contract.
func TestLeaderboardFileInventoryParity(t *testing.T) {
	sm := &SessionManager{logDirectory: t.TempDir()}
	raw := []byte("{\"EventId\":9999,\"summary\":{\"name\":\"Synthetic\",\"startTime\":1790000000}}\n{}\n")
	for _, id := range []string{"session-a.ndjson", "session-b.ndjson"} {
		if err := os.WriteFile(filepath.Join(sm.logDirectory, id), raw, 0600); err != nil {
			t.Fatal(err)
		}
	}
	sessions, err := sm.GetAllSessions()
	if err != nil {
		t.Fatal(err)
	}
	files := leaderboardapi.FileSessions{Directory: sm.logDirectory}
	sources, err := files.Inventory(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if len(sources) != len(sessions) {
		t.Fatal("inventory count mismatch")
	}
	for i, s := range sessions {
		var end, size, modified any
		if s.EndTime != 0 {
			end = s.EndTime
		}
		if s.FileSize != 0 {
			size = s.FileSize
		}
		if s.ModifiedMs != 0 {
			modified = s.ModifiedMs
		}
		signature, err := json.Marshal([]any{s.ID, s.StartTime, end, size, modified})
		if err != nil {
			t.Fatal(err)
		}
		if sources[i].Signature != string(signature) || sources[i].SessionID != s.ID {
			t.Fatal("inventory order/signature mismatch")
		}
	}
}
