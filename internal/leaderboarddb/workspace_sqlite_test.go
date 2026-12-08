package leaderboarddb

import (
	"context"
	"errors"
	_ "modernc.org/sqlite"
	"os"
	"testing"
)

// Required supported-toolchain verification before runtime activation.
func TestWorkspaceSQLitePublication(t *testing.T) {
	ctx := context.Background()
	dir := t.TempDir()
	p, e := Open(ctx, dir)
	if e != nil {
		t.Fatal(e)
	}
	defer p.Close()
	const start int64 = 1790000000000
	a := fixture("session-a.ndjson", start/1000, hitRecord("Player A", "Alchemic Sharpshooter", "without-time-shift", 30000, start, 100))
	b := fixture("session-b.ndjson", start/1000, hitRecord("Player A", "Alchemic Sharpshooter", "without-time-shift", 30000, start, 100))
	empty := fixture("session-empty.ndjson", start/1000)
	if _, e = p.ReplaceRecording(ctx, a, 0); e != nil {
		t.Fatal(e)
	}
	w, e := NewWorkspace(ctx, p, dir)
	if e != nil {
		t.Fatal(e)
	}
	defer w.Close()
	for i, r := range []Recording{b, a, empty} {
		if _, e = w.ReplaceRecording(ctx, r, int64(i)); e != nil {
			t.Fatal(e)
		}
	}
	q := Query{Arcana: "Mixed", Category: "without-time-shift", DurationMs: 30000}
	check := func(rev int64, id string) {
		t.Helper()
		s, e := p.Rank(ctx, q)
		if e != nil || s.Revision != rev || len(s.Results) != 1 || s.Results[0].SessionID != id {
			t.Fatal(s, e)
		}
	}
	check(1, a.SessionID)
	if _, e = w.Publish(ctx, 0, 3, func() bool { return true }); !errors.Is(e, ErrRevision) {
		t.Fatal(e)
	}
	n := 0
	if _, e = w.Publish(ctx, 1, 3, func() bool { n++; return n < 3 }); !errors.Is(e, ErrPublicationInterrupted) {
		t.Fatal(e)
	}
	check(1, a.SessionID)
	// Trigger fails after deletion and at least one staged insert. Rollback must
	// retain the primary generation, including its revision and exact tie order.
	if _, e = p.conn.ExecContext(ctx, `CREATE TRIGGER reject_workspace BEFORE INSERT ON recordings WHEN NEW.session_id='session-a.ndjson' BEGIN SELECT RAISE(ABORT,'fixture'); END`); e != nil {
		t.Fatal(e)
	}
	if _, e = w.Publish(ctx, 1, 3, func() bool { return true }); e == nil {
		t.Fatal("expected rollback")
	}
	check(1, a.SessionID)
	if _, e = p.conn.ExecContext(ctx, "DROP TRIGGER reject_workspace"); e != nil {
		t.Fatal(e)
	}
	if rev, e := w.Publish(ctx, 1, 3, func() bool { return true }); e != nil || rev != 2 {
		t.Fatal(rev, e)
	}
	check(2, b.SessionID)
	r, e := p.RecordingSnapshot(ctx, empty.SessionID, 2)
	if e != nil || r.Records == nil || len(r.Records) != 0 {
		t.Fatal(r, e)
	}
	if _, e = p.RecordingSnapshot(ctx, a.SessionID, 1); !errors.Is(e, ErrRevision) {
		t.Fatal(e)
	}
	if e = w.Close(); e != nil {
		t.Fatal(e)
	}
	if _, e = os.Stat(w.directory); !os.IsNotExist(e) {
		t.Fatal("workspace retained", e)
	}
	if e = p.Close(); e != nil {
		t.Fatal(e)
	}
	reopened, e := Open(ctx, dir)
	if e != nil {
		t.Fatal(e)
	}
	defer reopened.Close()
	p = reopened
	check(2, b.SessionID)
}
