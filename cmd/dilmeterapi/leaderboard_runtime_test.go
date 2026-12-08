package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/go-chi/chi/v5"
)

// Exercises the exact production mount, actual SQLite driver, and actual
// live-session guard without starting packet capture or using real user files.
func TestLeaderboardRuntimeMount(t *testing.T) {
	dir := t.TempDir()
	logs := filepath.Join(dir, "logs")
	if err := os.Mkdir(logs, 0700); err != nil {
		t.Fatal(err)
	}
	playerDB := filepath.Join(dir, "dilmeter.db")
	if err := os.WriteFile(playerDB, []byte("separate fixture"), 0600); err != nil {
		t.Fatal(err)
	}
	raw := []byte("{\"EventId\":9999,\"summary\":{\"name\":\"Synthetic\",\"startTime\":1790000000}}\n{}\n")
	path := filepath.Join(logs, "session-a.ndjson")
	if err := os.WriteFile(path, raw, 0600); err != nil {
		t.Fatal(err)
	}
	sm := &SessionManager{logDirectory: logs, currentSession: &Session{ID: liveSessionFilename}}
	pub := &eventPublisher{aggregator: NewAggregator()}
	router := chi.NewRouter()
	router.Get("/unrelated", func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(204) })
	lifecycle := mountLeaderboardRoutes(router, pub, sm, dir, []string{"127.0.0.1:8030"})
	if lifecycle == nil {
		t.Fatal("mount failed")
	}
	defer lifecycle.Close()
	if _, err := os.Stat(filepath.Join(dir, "databases", "leaderboards", "leaderboards.db")); !os.IsNotExist(err) {
		t.Fatal("eager database open", err)
	}
	request := func(method, path, body, origin string, want int) map[string]any {
		t.Helper()
		r := httptest.NewRequest(method, "http://127.0.0.1:8030"+path, strings.NewReader(body))
		if body != "" {
			r.Header.Set("Content-Type", "application/json")
		}
		if origin != "" {
			r.Header.Set("Origin", origin)
		}
		w := httptest.NewRecorder()
		router.ServeHTTP(w, r)
		if w.Code != want {
			t.Fatalf("%s %s got %d want %d: %s", method, path, w.Code, want, w.Body.String())
		}
		v := map[string]any{}
		if want != 204 {
			if e := json.Unmarshal(w.Body.Bytes(), &v); e != nil {
				t.Fatal(e)
			}
		}
		return v
	}
	const base = "/api/leaderboards"
	const origin = "http://127.0.0.1:8030"
	request("GET", "/unrelated", "", "", 204)
	s := request("GET", base+"/status", "", "", 200)
	if s["storageAvailable"] != true || s["updateAllowed"] != true {
		t.Fatal(s)
	}
	if _, err := os.Stat(filepath.Join(dir, "databases", "leaderboards", "leaderboards.db")); err != nil {
		t.Fatal(err)
	}
	request("POST", base+"/updates", `{"mode":"update","revision":0,"scoringVersion":7}`, "", 403)
	pub.aggregator.encounterStartTime = 1790000000
	s = request("GET", base+"/status", "", "", 200)
	if s["updateAllowed"] != false {
		t.Fatal(s)
	}
	request("GET", base+"/rankings?arcana=Mixed&category=without-time-shift", "", "", 200)
	request("POST", base+"/updates", `{"mode":"update","revision":0,"scoringVersion":7}`, origin, 409)
	pub.aggregator.Clear()
	op := request("POST", base+"/updates", `{"mode":"update","revision":0,"scoringVersion":7}`, origin, 201)
	token := op["operation"].(string)
	recordings := op["recordings"].([]any)
	if len(recordings) != 1 {
		t.Fatal(op)
	}
	sig := recordings[0].(map[string]any)["signature"]
	record := map[string]any{"playerName": "Player A", "playerKey": "player a", "playerId": "1", "arcanaName": "Alchemic Sharpshooter", "timeShiftCategory": "without-time-shift", "damage": 1000, "hits": 2, "startMs": int64(1790000000000), "endMs": int64(1790000030000), "sessionId": "session-a.ndjson", "sessionName": "Synthetic", "sessionStartMs": int64(1790000000000)}
	body, err := json.Marshal(map[string]any{"revision": 0, "scoringVersion": 7, "signature": sig, "records": []any{record}})
	if err != nil {
		t.Fatal(err)
	}
	request("PUT", base+"/updates/"+token+"/recordings/session-a.ndjson", string(body), origin, 200)
	request("POST", base+"/updates/"+token+"/finish", `{"revision":1}`, origin, 200)
	s = request("GET", base+"/status", "", "", 200)
	if s["indexedRecordings"] != float64(1) {
		t.Fatal(s)
	}
	if err := lifecycle.Close(); err != nil {
		t.Fatal(err)
	}
	if b, e := os.ReadFile(playerDB); e != nil || string(b) != "separate fixture" {
		t.Fatal("player database changed", e)
	}
	if b, e := os.ReadFile(path); e != nil || string(b) != string(raw) {
		t.Fatal("recording changed", e)
	}
	// Closing and remounting restores the committed index, not browser data.
	router = chi.NewRouter()
	next := mountLeaderboardRoutes(router, pub, sm, dir, []string{"127.0.0.1:8030"})
	if next == nil {
		t.Fatal("reopen mount")
	}
	defer next.Close()
	s = request("GET", base+"/status", "", "", 200)
	if s["indexedRecordings"] != float64(1) || s["revision"] != float64(1) {
		t.Fatal(s)
	}
	ranking := request("GET", base+"/rankings?arcana=Mixed&category=without-time-shift", "", "", 200)
	winners := ranking["windows"].(map[string]any)["30"].([]any)
	if len(winners) != 1 || winners[0].(map[string]any)["damage"] != float64(1000) {
		t.Fatal(ranking)
	}
}
