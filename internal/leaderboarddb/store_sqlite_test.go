package leaderboarddb

import (
	"context"
	"database/sql"
	"errors"
	"os"
	"path/filepath"
	"testing"

	_ "modernc.org/sqlite"
)

// These exercise the actual bundled driver in a supported Go toolchain. The
// independent SQL parity script covers the schema/query in restricted environments.
func TestSQLiteLifecycle(t *testing.T) {
	ctx := context.Background()
	dir := t.TempDir()
	p := filepath.Join(dir, "dilmeter.db")
	playerDB, err := sql.Open("sqlite", p)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = playerDB.Exec("CREATE TABLE players(id INTEGER PRIMARY KEY); INSERT INTO players VALUES(1)"); err != nil {
		t.Fatal(err)
	}
	if err = playerDB.Close(); err != nil {
		t.Fatal(err)
	}
	before, err := os.ReadFile(p)
	if err != nil {
		t.Fatal(err)
	}
	s, err := Open(ctx, dir)
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	const ordinary = "without-time-shift"
	const ts = "with-time-shift"
	const AS = "Alchemic Sharpshooter"
	const DD = "Dark Diviner"
	const base int64 = 1790000000000
	a := fixture("session-a.ndjson", base/1000, hitRecord("Player A", AS, ordinary, 10000, base, 100), hitRecord("Player A", DD, ordinary, 30000, base, 300), hitRecord("Player B", AS, ordinary, 10000, base, 90))
	b := fixture("session-b.ndjson", base/1000+100, hitRecord("Player A", DD, ordinary, 10000, base+100000, 110), hitRecord("Player A", AS, ts, 10000, base+100000, 999), hitRecord("Player A", AS, ordinary, 10000, base+100000, 80))
	rev, err := s.ReplaceRecording(ctx, a, 0)
	if err != nil || rev != 1 {
		t.Fatal(rev, err)
	}
	rev, err = s.ReplaceRecording(ctx, b, rev)
	if err != nil || rev != 2 {
		t.Fatal(rev, err)
	}
	q := Query{Arcana: "Mixed", Category: ordinary, DurationMs: 10000}
	snap, err := s.Rank(ctx, q)
	if err != nil || snap.Revision != 2 || len(snap.Results) != 2 || snap.Results[0].ArcanaName != DD || snap.Results[0].Damage != 110 {
		t.Fatal(snap, err)
	}
	q.Arcana = AS
	snap, err = s.Rank(ctx, q)
	if err != nil || snap.Results[0].Damage != 100 {
		t.Fatal(snap, err)
	}
	q.PlayerKey = "player a"
	history, err := s.History(ctx, q)
	if err != nil || len(history.Results) != 2 || history.Results[1].Damage != 80 {
		t.Fatal(history, err)
	}
	from := base + 1
	q.FromMs = &from
	snap, err = s.Rank(ctx, q)
	if err != nil || len(snap.Results) != 1 || snap.Results[0].Damage != 80 {
		t.Fatal(snap, err)
	}
	q.FromMs = nil
	if _, err = s.ReplaceRecording(ctx, a, 1); !errors.Is(err, ErrRevision) {
		t.Fatal(err)
	}
	// Fail mid-transaction at the actual SQL insert, after the old winners have
	// been deleted. A trigger is test-only; the old winners and revision survive.
	if _, err = s.conn.ExecContext(ctx, `CREATE TRIGGER reject_fixture BEFORE INSERT ON burst_records WHEN NEW.damage=12345 BEGIN SELECT RAISE(ABORT,'fixture'); END`); err != nil {
		t.Fatal(err)
	}
	bad := fixture(a.SessionID, base/1000, hitRecord("Player A", AS, ordinary, 10000, base, 12345))
	if _, err = s.ReplaceRecording(ctx, bad, 2); err == nil {
		t.Fatal("expected rollback")
	}
	snap, err = s.Rank(ctx, q)
	if err != nil || snap.Revision != 2 || snap.Results[0].Damage != 100 {
		t.Fatal(snap, err)
	}
	if _, err = s.conn.ExecContext(ctx, "DROP TRIGGER reject_fixture"); err != nil {
		t.Fatal(err)
	}
	rev, err = s.ReplaceRecording(ctx, fixture(a.SessionID, base/1000), 2)
	if err != nil || rev != 3 {
		t.Fatal(rev, err)
	}
	rev, err = s.DeleteRecording(ctx, b.SessionID, 3)
	if err != nil || rev != 4 {
		t.Fatal(rev, err)
	}
	snap, err = s.Rank(ctx, q)
	if err != nil || len(snap.Results) != 0 {
		t.Fatal(snap, err)
	}
	if err = s.Close(); err != nil {
		t.Fatal(err)
	}
	reopened, err := Open(ctx, dir)
	if err != nil {
		t.Fatal(err)
	}
	defer reopened.Close()
	if rev, err = reopened.Revision(ctx); err != nil || rev != 4 {
		t.Fatal(rev, err)
	}
	after, err := os.ReadFile(p)
	if err != nil || string(after) != string(before) {
		t.Fatal("player database changed", err)
	}
}
func TestRejectForeignAndCorruptDB(t *testing.T) {
	ctx := context.Background()
	dir := t.TempDir()
	path := filepath.Join(dir, Filename)
	db, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec("CREATE TABLE unrelated(id INTEGER)"); err != nil {
		t.Fatal(err)
	}
	db.Close()
	if s, err := Open(ctx, dir); !errors.Is(err, ErrIncompatible) {
		if s != nil {
			s.Close()
		}
		t.Fatal(err)
	}
	if err = os.Remove(path); err != nil {
		t.Fatal(err)
	}
	if err = os.WriteFile(path, []byte("not a sqlite database"), 0600); err != nil {
		t.Fatal(err)
	}
	if s, err := Open(ctx, dir); err == nil {
		s.Close()
		t.Fatal("opened corrupt DB")
	}
	bytes, err := os.ReadFile(path)
	if err != nil || string(bytes) != "not a sqlite database" {
		t.Fatal("corrupt file modified", err)
	}
}
