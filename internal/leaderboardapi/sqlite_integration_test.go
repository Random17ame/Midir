package leaderboardapi

import (
	"context"
	"os"
	"path/filepath"
	"testing"

	db "github.com/Marcentus/Midir/internal/leaderboarddb"
	_ "modernc.org/sqlite"
)

// Run with the actual Midir driver and supported toolchain before mounting.
func TestSQLiteHTTPIntegration(t *testing.T) {
	ctx := context.Background()
	directory := t.TempDir()
	logs := filepath.Join(directory, "logs")
	if err := os.Mkdir(logs, 0700); err != nil {
		t.Fatal(err)
	}
	playerDB := filepath.Join(directory, "dilmeter.db")
	if err := os.WriteFile(playerDB, []byte("separate fixture"), 0600); err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(logs, "session-a.ndjson")
	raw := []byte("{\"EventId\":9999,\"summary\":{\"name\":\"Synthetic\",\"startTime\":1790000000}}\n{}\n")
	if err := os.WriteFile(path, raw, 0600); err != nil {
		t.Fatal(err)
	}
	store, err := db.Open(ctx, directory)
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	files := FileSessions{logs}
	s, err := files.Lookup(ctx, "session-a.ndjson")
	if err != nil {
		t.Fatal(err)
	}
	api := New(store, files, func() string { return "" }, []string{"Alchemic Sharpshooter"})
	h := api.Handler()
	op := call(t, h, "POST", "/updates", `{"mode":"update","scoringVersion":7,"revision":0}`, 201)["operation"].(string)
	record := score(s)
	records := []db.Record{record}
	call(t, h, "PUT", "/updates/"+op+"/recordings/"+s.SessionID, submitBody(s, 0, records), 200)
	call(t, h, "POST", "/updates/"+op+"/finish", `{"revision":1}`, 200)
	catalog := call(t, h, "GET", "/catalog?revision=1", "", 200)
	entries := catalog["entries"].([]any)
	if len(entries) != 1 || entries[0].(map[string]any)["signature"] != s.Signature {
		t.Fatal(catalog)
	}
	call(t, h, "GET", "/catalog?revision=0", "", 409)
	v := call(t, h, "GET", "/rankings?arcana=Mixed&category=without-time-shift", "", 200)
	windows := v["windows"].(map[string]any)
	if len(windows["30"].([]any)) != 1 || len(windows["10"].([]any)) != 0 {
		t.Fatal(v)
	}
	v = call(t, h, "GET", "/history?arcana=Mixed&category=without-time-shift&durationMs=30000&playerKey=player+a", "", 200)
	if len(v["results"].([]any)) != 1 {
		t.Fatal(v)
	}
	if err = store.Close(); err != nil {
		t.Fatal(err)
	}
	reopened, err := db.Open(ctx, directory)
	if err != nil {
		t.Fatal(err)
	}
	defer reopened.Close()
	rev, n, err := reopened.Status(ctx)
	if err != nil || rev != 1 || n != 1 {
		t.Fatal(rev, n, err)
	}
	if bytes, err := os.ReadFile(path); err != nil || string(bytes) != string(raw) {
		t.Fatal("saved recording changed", err)
	}
	if bytes, err := os.ReadFile(playerDB); err != nil || string(bytes) != "separate fixture" {
		t.Fatal("player database changed", err)
	}
}
