package sessionsdb

import (
	"context"
	"database/sql"
	"os"
	"path/filepath"
	"testing"

	_ "modernc.org/sqlite"
)

// This tests the actual bundled driver and the production reconciliation path.
func TestSQLiteSessionCatalog(t *testing.T) {
	ctx := context.Background()
	dir := t.TempDir()
	logs := filepath.Join(dir, "logs")
	if err := os.Mkdir(logs, 0700); err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{"dilmeter.db", "leaderboards.db"} {
		db, err := sql.Open("sqlite", filepath.Join(dir, name))
		if err != nil {
			t.Fatal(err)
		}
		if _, err = db.Exec("CREATE TABLE sentinel(id INTEGER); INSERT INTO sentinel VALUES (7)"); err != nil {
			t.Fatal(err)
		}
		if err = db.Close(); err != nil {
			t.Fatal(err)
		}
	}
	before := map[string]string{}
	for _, name := range []string{"dilmeter.db", "leaderboards.db"} {
		b, err := os.ReadFile(filepath.Join(dir, name))
		if err != nil {
			t.Fatal(err)
		}
		before[name] = string(b)
	}
	id := "session-a.ndjson"
	raw := fixtureHeader("Fixture", 1790000000)
	writeFixture(t, logs, id, raw)
	lib, err := OpenLibrary(ctx, dir, logs)
	if err != nil {
		t.Fatal(err)
	}
	defer lib.Close()
	if _, err := os.Stat(filepath.Join(dir, "databases", "sessions", Filename)); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Lstat(filepath.Join(dir, Filename)); !os.IsNotExist(err) {
		t.Fatal("catalog escaped its storage directory", err)
	}
	rows, stats, err := lib.Reconcile(ctx, allowed)
	if err != nil || len(rows) != 1 || stats.Decoded != 1 {
		t.Fatal(stats, err)
	}
	if _, err := OpenLibrary(ctx, dir, logs); err == nil {
		t.Fatal("second catalog owner accepted")
	}
	store := lib.store.(*Store)
	if _, err = store.conn.ExecContext(ctx, `CREATE TRIGGER fail_fixture BEFORE INSERT ON sessions WHEN NEW.filename='session-b.ndjson' BEGIN SELECT RAISE(ABORT,'fixture'); END`); err != nil {
		t.Fatal(err)
	}
	writeFixture(t, logs, id, fixtureHeader("Changed", 1790000000))
	writeFixture(t, logs, "session-b.ndjson", fixtureHeader("Second", 1790000001))
	if _, _, err = lib.Reconcile(ctx, allowed); err == nil {
		t.Fatal("expected failed transaction")
	}
	rows, err = lib.Cached(ctx)
	if err != nil || len(rows) != 1 || rows[0].Metadata.Name != "Fixture" {
		t.Fatal(rows, err)
	}
	if _, err = store.conn.ExecContext(ctx, "DROP TRIGGER fail_fixture"); err != nil {
		t.Fatal(err)
	}
	rows, stats, err = lib.Reconcile(ctx, allowed)
	if err != nil || len(rows) != 2 || stats.Decoded != 2 {
		t.Fatal(stats, err)
	}
	if err = lib.Close(); err != nil {
		t.Fatal(err)
	}
	reopened, err := OpenLibrary(ctx, dir, logs)
	if err != nil {
		t.Fatal(err)
	}
	defer reopened.Close()
	rows, stats, err = reopened.Reconcile(ctx, allowed)
	if err != nil || len(rows) != 2 || stats.Reused != 2 || stats.Decoded != 0 {
		t.Fatal(stats, err)
	}
	if err = os.Remove(filepath.Join(logs, id)); err != nil {
		t.Fatal(err)
	}
	rows, stats, err = reopened.Reconcile(ctx, allowed)
	if err != nil || len(rows) != 1 || stats.Deleted != 1 {
		t.Fatal(stats, err)
	}
	if err = reopened.Close(); err != nil {
		t.Fatal(err)
	}
	if _, err = RecoverLibrary(ctx, dir, allowed); err == nil {
		t.Fatal("healthy database quarantined")
	}
	for name, want := range before {
		b, err := os.ReadFile(filepath.Join(dir, name))
		if err != nil || string(b) != want {
			t.Fatal("unrelated database modified", name, err)
		}
	}
	if b, err := os.ReadFile(filepath.Join(logs, "session-b.ndjson")); err != nil || string(b) != fixtureHeader("Second", 1790000001) {
		t.Fatal("recording modified", err)
	}
}

func TestSQLiteCatalogDirectoryBinding(t *testing.T) {
	ctx := context.Background()
	root := t.TempDir()
	a, b := filepath.Join(root, "a"), filepath.Join(root, "b")
	for _, dir := range []string{a, b} {
		if err := os.Mkdir(dir, 0700); err != nil {
			t.Fatal(err)
		}
	}
	id := "session-a.ndjson"
	writeFixture(t, a, id, fixtureHeader("Alpha", 1790000000))
	writeFixture(t, b, id, fixtureHeader("Bravo", 1790000000))
	info, err := os.Stat(filepath.Join(a, id))
	if err != nil {
		t.Fatal(err)
	}
	if err = os.Chtimes(filepath.Join(b, id), info.ModTime(), info.ModTime()); err != nil {
		t.Fatal(err)
	}
	l, err := OpenLibrary(ctx, root, a)
	if err != nil {
		t.Fatal(err)
	}
	if _, _, err = l.Reconcile(ctx, allowed); err != nil {
		t.Fatal(err)
	}
	if err = l.Close(); err != nil {
		t.Fatal(err)
	}
	l, err = OpenLibrary(ctx, root, b)
	if err != nil {
		t.Fatal(err)
	}
	defer l.Close()
	rows, stats, err := l.Reconcile(ctx, allowed)
	if err != nil || stats.Decoded != 1 || len(rows) != 1 || rows[0].Metadata.Name != "Bravo" {
		t.Fatal(rows, stats, err)
	}
}
