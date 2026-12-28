package databaselayout

import (
	"context"
	"database/sql"
	"encoding/json"
	"os"
	"path/filepath"
	"testing"

	lb "github.com/Marcentus/Midir/internal/leaderboarddb"
	_ "modernc.org/sqlite"
)

func TestRelocateDatabases(t *testing.T) {
	ctx := context.Background()
	root := t.TempDir()
	root, err := Root(root)
	if err != nil {
		t.Fatal(err)
	}
	db, err := sql.Open("sqlite", filepath.Join(root, Players.Filename))
	if err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec(`PRAGMA journal_mode=WAL; CREATE TABLE players(id INTEGER PRIMARY KEY,name TEXT,race_id INTEGER); CREATE TABLE system_metadata(key TEXT PRIMARY KEY,value TEXT); INSERT INTO players VALUES(42,'Player A',1); INSERT INTO system_metadata VALUES('fixture','preserve');`); err != nil {
		t.Fatal(err)
	}
	if err = db.Close(); err != nil {
		t.Fatal(err)
	}
	s, err := lb.Open(ctx, root)
	if err != nil {
		t.Fatal(err)
	}
	const start int64 = 1790000000000
	const id = "session-fixture.ndjson"
	sig, _ := json.Marshal([]any{id, start / 1000, nil, 100, 200})
	recording := lb.Recording{SessionID: id, Signature: string(sig), RecordingStartMs: start, SessionName: "Fixture", Records: []lb.Record{{PlayerName: "Player A", PlayerKey: "player a", ArcanaName: "Alchemic Sharpshooter", Category: "without-time-shift", StartMs: start, EndMs: start + 30000, Damage: 12345, Hits: 2, SessionID: id, SessionName: "Fixture"}}}
	if rev, e := s.ReplaceRecording(ctx, recording, 0); e != nil || rev != 1 {
		t.Fatal(rev, e)
	}
	if err = s.Close(); err != nil {
		t.Fatal(err)
	}
	sentinel := filepath.Join(root, "trackerdb.db")
	if err = os.WriteFile(sentinel, []byte("unrelated"), 0600); err != nil {
		t.Fatal(err)
	}
	for _, k := range []Kind{Players, Leaderboards} {
		moved, err := Relocate(ctx, root, k)
		if err != nil || !moved {
			t.Fatal(k, moved, err)
		}
		if _, err = os.Stat(filepath.Join(root, k.Filename)); !os.IsNotExist(err) {
			t.Fatal("old main still exists", err)
		}
		dir, err := Resolve(root, k)
		if err != nil || dir != filepath.Join(root, "databases", k.Folder) {
			t.Fatal(dir, err)
		}
		moved, err = Relocate(ctx, root, k)
		if err != nil || moved {
			t.Fatal("not idempotent", err)
		}
	}
	dir, _ := Resolve(root, Players)
	db, err = sql.Open("sqlite", filepath.Join(dir, Players.Filename))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	var value string
	if err = db.QueryRow("SELECT name FROM players WHERE id=42").Scan(&value); err != nil || value != "Player A" {
		t.Fatal(value, err)
	}
	if err = db.QueryRow("SELECT value FROM system_metadata WHERE key='fixture'").Scan(&value); err != nil || value != "preserve" {
		t.Fatal(value, err)
	}
	dir, _ = Resolve(root, Leaderboards)
	s, err = lb.Open(ctx, dir)
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	if err = s.CheckHealth(ctx); err != nil {
		t.Fatal(err)
	}
	snap, err := s.Rank(ctx, lb.Query{Arcana: "Mixed", Category: "without-time-shift", DurationMs: 30000})
	if err != nil || snap.Revision != 1 || len(snap.Results) != 1 || snap.Results[0].Damage != 12345 {
		t.Fatal(snap, err)
	}
	if raw, err := os.ReadFile(sentinel); err != nil || string(raw) != "unrelated" {
		t.Fatal(err)
	}
}
func TestRelocateRefusesForeignPlayerDatabase(t *testing.T) {
	root := t.TempDir()
	path := filepath.Join(root, Players.Filename)
	db, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec("CREATE TABLE foreign_data(id INTEGER)"); err != nil {
		t.Fatal(err)
	}
	db.Close()
	if moved, err := Relocate(context.Background(), root, Players); err == nil || moved {
		t.Fatal("foreign database moved")
	}
	if _, err = os.Stat(path); err != nil {
		t.Fatal(err)
	}
}
