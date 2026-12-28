package main

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
)

func TestSessionLibraryManagerLifecycle(t *testing.T) {
	ctx := context.Background()
	root := t.TempDir()
	sm, err := NewSessionManager(filepath.Join(root, "logs"), false)
	if err != nil {
		t.Fatal(err)
	}
	if err = sm.openSessionLibrary(ctx, root); err != nil {
		t.Fatal(err)
	}
	defer sm.sessionLibrary.Close()
	// New save can reuse the exact compact metadata without decoding the header.
	if _, err = sm.StartLiveSession(); err != nil {
		t.Fatal(err)
	}
	saved, err := sm.SaveLiveSessionResult("Fixture")
	if err != nil {
		t.Fatal(err)
	}
	rows, stats, err := sm.indexedSessions(ctx, func() bool { return true })
	if err != nil || len(rows) != 1 || stats.Published != 1 || rows[0].Name != saved.Name || rows[0].Summary.RecordingID != saved.Summary.RecordingID {
		t.Fatal(rows, stats, err)
	}
	// Legacy and database paths use the same public signatures.
	legacy, err := sm.GetAllSessions()
	if err != nil || len(legacy) != 1 || legacy[0].FileSize != rows[0].FileSize || legacy[0].ModifiedMs != rows[0].ModifiedMs {
		t.Fatal(err)
	}
	if _, err = sm.RenameSession(saved.ID, "Renamed fixture"); err != nil {
		t.Fatal(err)
	}
	rows, stats, err = sm.indexedSessions(ctx, func() bool { return true })
	if err != nil || len(rows) != 1 || rows[0].Name != "Renamed fixture" || stats.Decoded != 1 || rows[0].Summary.RecordingID != saved.Summary.RecordingID {
		t.Fatal(rows, stats, err)
	}
	// Capture lock is not required for an indexed listing. Do not use a guard
	// that takes it in this synthetic test; production will use TryRLock.
	sm.mu.Lock()
	rows, stats, err = sm.indexedSessions(ctx, func() bool { return true })
	sm.mu.Unlock()
	if err != nil || len(rows) != 1 || stats.Reused != 1 {
		t.Fatal(stats, err)
	}
	if err = sm.sessionLibrary.Close(); err != nil {
		t.Fatal(err)
	}
	// A closed catalog does not prevent a real file mutation. Legacy listing
	// remains available, and the original save still exists until explicit delete.
	if _, err = sm.RenameSession(saved.ID, "After database failure"); err != nil {
		t.Fatal(err)
	}
	legacy, err = sm.GetAllSessions()
	if err != nil || len(legacy) != 1 || legacy[0].Name != "After database failure" {
		t.Fatal(err)
	}
	if err = sm.DeleteSession("../sessions.db"); err == nil {
		t.Fatal("database accepted as saved recording")
	}
	if _, err = os.Stat(filepath.Join(root, "databases", "sessions", "sessions.db")); err != nil {
		t.Fatal(err)
	}
	if err = sm.DeleteSession(saved.ID); err != nil {
		t.Fatal(err)
	}
	if _, err = os.Stat(filepath.Join(sm.logDirectory, saved.ID)); !os.IsNotExist(err) {
		t.Fatal(err)
	}
}

func TestSessionLibraryMigration(t *testing.T) {
	ctx := context.Background()
	previousDB, previousPub := db, globalPub
	testDB, err := sql.Open("sqlite", ":memory:")
	if err != nil {
		t.Fatal(err)
	}
	db, globalPub = testDB, nil
	defer func() { testDB.Close(); db, globalPub = previousDB, previousPub }()
	if _, err = db.Exec(`CREATE TABLE players (id INTEGER PRIMARY KEY, name TEXT, race_id INTEGER)`); err != nil {
		t.Fatal(err)
	}
	root := t.TempDir()
	sm, err := NewSessionManager(filepath.Join(root, "logs"), false)
	if err != nil {
		t.Fatal(err)
	}
	if err = sm.openSessionLibrary(ctx, root); err != nil {
		t.Fatal(err)
	}
	defer sm.sessionLibrary.Close()
	id := "2026-01-01_20-00-00_Fixture.ndjson"
	start := int64(1790000000)
	events := []iEvent{
		&eventEntityAppear{eventBase: eventBase{EventId: eventIdEntityAppear, At: start, Id: "123456"}, Name: "Player A", RaceId: 8001},
		&eventEntityAppear{eventBase: eventBase{EventId: eventIdEntityAppear, At: start, Id: "99999"}, Name: "Bronntanas", RaceId: 7602, CurrentHP: 1000, MaxHP: 1000},
		&eventDamage{eventBase: eventBase{EventId: eventIdDamage, At: start + 1, Id: "123456"}, TargetId: "99999", SkillId: 100, Damage: 500, AtMs: (start+1)*1000 + 42},
		&eventDamage{eventBase: eventBase{EventId: eventIdDamage, At: start + 3, Id: "123456"}, TargetId: "99999", SkillId: 100, Damage: 500, AtMs: (start+3)*1000 + 42}}
	var raw bytes.Buffer
	for _, e := range events {
		if err = json.NewEncoder(&raw).Encode(e); err != nil {
			t.Fatal(err)
		}
	}
	path := filepath.Join(sm.logDirectory, id)
	if err = os.WriteFile(path, raw.Bytes(), 0600); err != nil {
		t.Fatal(err)
	}
	rows, _, err := sm.indexedSessions(ctx, func() bool { return true })
	if err != nil || len(rows) != 1 || rows[0].Summary != nil {
		t.Fatal(rows, err)
	}
	if err = sm.MigrateSession(id); err != nil {
		t.Fatal(err)
	}
	rows, stats, err := sm.indexedSessions(ctx, func() bool { return true })
	if err != nil || len(rows) != 1 || stats.Decoded != 1 || rows[0].Summary == nil || rows[0].Summary.RecordingID == "" {
		t.Fatal(rows, stats, err)
	}
	actual, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	_, tail, ok := bytes.Cut(actual, []byte("\n"))
	if !ok || !bytes.Equal(tail, raw.Bytes()) {
		t.Fatal("migration altered event evidence")
	}
	if err = sm.DeleteSession(id); err != nil {
		t.Fatal(err)
	}
	rows, stats, err = sm.indexedSessions(ctx, func() bool { return true })
	if err != nil || len(rows) != 0 || stats.Deleted != 1 {
		t.Fatal(rows, stats, err)
	}
}
