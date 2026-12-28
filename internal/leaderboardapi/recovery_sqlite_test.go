package leaderboardapi

import (
	"context"
	db "github.com/Marcentus/Midir/internal/leaderboarddb"
	_ "modernc.org/sqlite"
	"os"
	"path/filepath"
	"testing"
)

// Actual-driver coverage, not exercised by the isolated stdlib test runner.
func TestSQLiteLifecycleRecovery(t *testing.T) {
	ctx := context.Background()
	dir := t.TempDir()
	path := filepath.Join(dir, db.Filename)
	player := filepath.Join(dir, "dilmeter.db")
	if e := os.WriteFile(player, []byte("player database fixture"), 0600); e != nil {
		t.Fatal(e)
	}
	l, e := NewLifecycle(dir, FileSessions{Directory: dir}, func() string { return "" }, []string{"Alchemic Sharpshooter"})
	if e != nil {
		t.Fatal(e)
	}
	s := call(t, l, "GET", "/status", "", 200)
	if s["storageAvailable"] != true {
		t.Fatal(s)
	}
	call(t, l, "POST", "/recovery", `{"confirm":true}`, 409)
	if e = l.Close(); e != nil {
		t.Fatal(e)
	}
	// Corrupt the main file, retaining SQLite's ownership/schema header. No open
	// connection, no fake error code, no sidecar mutation by the fixture.
	if e = os.Truncate(path, 100); e != nil {
		t.Fatal(e)
	}
	damaged, e := os.ReadFile(path)
	if e != nil {
		t.Fatal(e)
	}
	if s, e := db.Open(ctx, dir); e == nil {
		s.Close()
		t.Fatal("corrupt database opened")
	} else if !db.IsCorruption(e) {
		t.Fatal("driver did not report recognized corruption", e)
	}
	l, e = NewLifecycle(dir, FileSessions{Directory: dir}, func() string { return "" }, nil)
	if e != nil {
		t.Fatal(e)
	}
	defer l.Close()
	s = call(t, l, "GET", "/status", "", 200)
	if s["recoveryAvailable"] != true || s["storageAvailable"] != false {
		t.Fatal(s)
	}
	v := call(t, l, "POST", "/recovery", `{"confirm":true}`, 200)
	if v["revision"] != float64(0) || v["reindexRequired"] != true {
		t.Fatal(v)
	}
	b, e := os.ReadFile(filepath.Join(dir, v["quarantine"].(string), db.Filename))
	if e != nil || string(b) != string(damaged) {
		t.Fatal("quarantine changed bytes", e)
	}
	b, e = os.ReadFile(player)
	if e != nil || string(b) != "player database fixture" {
		t.Fatal("player database changed", e)
	}
	s = call(t, l, "GET", "/status", "", 200)
	if s["storageAvailable"] != true || s["indexedRecordings"] != float64(0) {
		t.Fatal(s)
	}
}
