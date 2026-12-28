package leaderboardapi

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	db "github.com/Marcentus/Midir/internal/leaderboarddb"
)

type fakeRepo struct {
	revision int64
	rows     map[string]db.Recording
	order    []string
	fail     bool
	split    bool
	history  []db.Result
}

func (f *fakeRepo) Status(context.Context) (int64, int, error) { return f.revision, len(f.rows), nil }
func (f *fakeRepo) Catalog(context.Context) (db.CatalogSnapshot, error) {
	s := db.CatalogSnapshot{Revision: f.revision}
	for _, id := range f.order {
		if r, ok := f.rows[id]; ok {
			s.Entries = append(s.Entries, db.CatalogEntry{SessionID: id, Signature: r.Signature})
		}
	}
	return s, nil
}
func (f *fakeRepo) Rank(_ context.Context, q db.Query) (db.Snapshot, error) {
	rev := f.revision
	if f.split && q.DurationMs == 60000 {
		rev++
	}
	return db.Snapshot{Revision: rev, Results: []db.Result{}}, nil
}
func (f *fakeRepo) HistoryPage(_ context.Context, q db.Query, limit, offset int) (db.Snapshot, error) {
	end := offset + limit
	if end > len(f.history) {
		end = len(f.history)
	}
	if offset > end {
		offset = end
	}
	return db.Snapshot{Revision: f.revision, Results: f.history[offset:end]}, nil
}
func (f *fakeRepo) ReplaceRecording(_ context.Context, r db.Recording, rev int64) (int64, error) {
	if rev != f.revision {
		return 0, db.ErrRevision
	}
	if f.fail {
		return 0, fmt.Errorf("disk full")
	}
	if _, ok := f.rows[r.SessionID]; !ok {
		f.order = append(f.order, r.SessionID)
	}
	f.rows[r.SessionID] = r
	f.revision++
	return f.revision, nil
}
func (f *fakeRepo) DeleteRecording(_ context.Context, id string, rev int64) (int64, error) {
	if rev != f.revision {
		return 0, db.ErrRevision
	}
	delete(f.rows, id)
	f.revision++
	return f.revision, nil
}

type fakeFiles struct {
	sources    []Source
	unlisted   map[string]bool
	lookupHook func()
}

func (f *fakeFiles) Inventory(context.Context) ([]Source, error) { return f.sources, nil }
func (f *fakeFiles) Lookup(_ context.Context, id string) (Source, error) {
	if f.lookupHook != nil {
		f.lookupHook()
	}
	for _, s := range f.sources {
		if s.SessionID == id {
			return s, nil
		}
	}
	return Source{}, os.ErrNotExist
}
func (f *fakeFiles) Absent(_ context.Context, id string) (bool, error) {
	if f.unlisted[id] {
		return false, nil
	}
	for _, s := range f.sources {
		if s.SessionID == id {
			return false, nil
		}
	}
	return true, nil
}
func source(id string, size int) Source {
	return Source{SessionID: id, Signature: fmt.Sprintf(`[%q,1790000000,null,%d,200]`, id, size), RecordingStartMs: 1790000000000, SessionName: "Synthetic"}
}
func score(s Source) db.Record {
	return db.Record{SessionID: s.SessionID, SessionName: "untrusted", PlayerName: "Player A", PlayerKey: "player a", ArcanaName: "Alchemic Sharpshooter", Category: "without-time-shift", Damage: 100, Hits: 1, StartMs: s.RecordingStartMs, EndMs: s.RecordingStartMs + 30000}
}
func call(t *testing.T, h http.Handler, method, path, body string, want int) map[string]any {
	t.Helper()
	req := httptest.NewRequest(method, path, strings.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	w := httptest.NewRecorder()
	h.ServeHTTP(w, req)
	if w.Code != want {
		t.Fatalf("%s %s: got %d want %d: %s", method, path, w.Code, want, w.Body)
	}
	var v map[string]any
	if err := json.Unmarshal(w.Body.Bytes(), &v); err != nil {
		t.Fatal(err)
	}
	return v
}
func submitBody(s Source, rev int64, records []db.Record) string {
	b, _ := json.Marshal(map[string]any{"revision": rev, "scoringVersion": 7, "signature": s.Signature, "records": records})
	return string(b)
}
func TestUpdateLifecycle(t *testing.T) {
	repo := &fakeRepo{rows: map[string]db.Recording{}}
	a, b := source("session-a.ndjson", 100), source("session-b.ndjson", 100)
	files := &fakeFiles{sources: []Source{a, b}}
	reason := ""
	api := New(repo, files, func() string { return reason }, []string{"Alchemic Sharpshooter"})
	h := api.Handler()
	begin := func(rev int64) string {
		return call(t, h, "POST", "/updates", fmt.Sprintf(`{"mode":"update","scoringVersion":7,"revision":%d}`, rev), 201)["operation"].(string)
	}
	if v := call(t, h, "GET", "/status", "", 200); v["updateAllowed"] != true || v["indexedRecordings"] != float64(0) {
		t.Fatal(v)
	}
	reason = "Save or clear"
	call(t, h, "POST", "/updates", `{"mode":"update","scoringVersion":7,"revision":0}`, 409)
	call(t, h, "GET", "/rankings?arcana=Mixed&category=without-time-shift", "", 200)
	reason = ""
	op := begin(0)
	path := "/updates/" + op
	call(t, h, "POST", "/updates", `{"mode":"update","scoringVersion":7,"revision":0}`, 409)
	call(t, h, "PUT", path+"/recordings/"+b.SessionID, submitBody(b, 0, []db.Record{score(b)}), 409)
	bad := score(a)
	bad.ArcanaName = "Mixed"
	call(t, h, "PUT", path+"/recordings/"+a.SessionID, submitBody(a, 0, []db.Record{bad}), 400)
	call(t, h, "PUT", path+"/recordings/"+a.SessionID, submitBody(a, 0, nil), 400)
	repo.fail = true
	call(t, h, "PUT", path+"/recordings/"+a.SessionID, submitBody(a, 0, []db.Record{score(a)}), 503)
	repo.fail = false
	call(t, h, "PUT", path+"/recordings/"+a.SessionID, submitBody(a, 0, []db.Record{score(a)}), 200)
	if repo.rows[a.SessionID].Records[0].SessionName != a.SessionName || repo.revision != 1 {
		t.Fatal(repo.rows)
	}
	call(t, h, "PUT", path+"/recordings/"+b.SessionID, submitBody(b, 0, []db.Record{}), 409)
	files.lookupHook = func() { reason = "Combat started during lookup" }
	call(t, h, "PUT", path+"/recordings/"+b.SessionID, submitBody(b, 1, []db.Record{}), 409)
	files.lookupHook = nil
	reason = ""
	if repo.revision != 1 || len(repo.rows) != 1 {
		t.Fatal(repo.rows)
	}
	op = begin(1)
	path = "/updates/" + op
	call(t, h, "PUT", path+"/recordings/"+b.SessionID, submitBody(b, 1, []db.Record{}), 200)
	if v := call(t, h, "POST", path+"/finish", `{"revision":2}`, 200); v["complete"] != true || len(repo.rows) != 2 {
		t.Fatal(v)
	}
	// A changed file can't be committed using its old signature. Cancellation preserves prior commits.
	a2 := source(a.SessionID, 200)
	files.sources = []Source{a2}
	op = begin(2)
	path = "/updates/" + op
	files.sources = []Source{source(a.SessionID, 300)}
	call(t, h, "PUT", path+"/recordings/"+a.SessionID, submitBody(a2, 2, []db.Record{}), 409)
	call(t, h, "DELETE", path, "", 200)
	// Unreadable/unlisted file isn't pruned and update isn't marked complete.
	files.sources = []Source{a2}
	files.unlisted = map[string]bool{b.SessionID: true}
	op = begin(2)
	path = "/updates/" + op
	call(t, h, "PUT", path+"/recordings/"+a.SessionID, submitBody(a2, 2, []db.Record{}), 200)
	v := call(t, h, "POST", path+"/finish", `{"revision":3}`, 200)
	if v["complete"] != false || len(repo.rows) != 2 {
		t.Fatal(v)
	}
	files.unlisted = nil
	op = begin(3)
	v = call(t, h, "POST", "/updates/"+op+"/finish", `{"revision":3}`, 200)
	if v["complete"] != true || len(repo.rows) != 1 || repo.revision != 4 {
		t.Fatal(v)
	}
}
func TestQueryAndLease(t *testing.T) {
	repo := &fakeRepo{rows: map[string]db.Recording{}, history: make([]db.Result, 4)}
	files := &fakeFiles{}
	api := New(repo, files, func() string { return "" }, []string{"Alchemic Sharpshooter"})
	now := time.Unix(100, 0)
	api.now = func() time.Time { return now }
	h := api.Handler()
	q := "?arcana=Mixed&category=without-time-shift&durationMs=30000&playerKey=player+a&limit=2"
	v := call(t, h, "GET", "/history"+q, "", 200)
	if v["nextOffset"] != float64(2) || len(v["results"].([]any)) != 2 {
		t.Fatal(v)
	}
	call(t, h, "GET", "/history"+q+"&offset=2", "", 400)
	v = call(t, h, "GET", "/history"+q+"&offset=2&revision=0", "", 200)
	if v["nextOffset"] != nil {
		t.Fatal(v)
	}
	repo.revision = 1
	call(t, h, "GET", "/history"+q+"&offset=2&revision=0", "", 409)
	call(t, h, "GET", "/rankings?arcana=unknown&category=without-time-shift", "", 400)
	repo.split = true
	call(t, h, "GET", "/rankings?arcana=Mixed&category=without-time-shift", "", 409)
	repo.split = false
	call(t, h, "POST", "/updates", `{"mode":"rebuild","scoringVersion":7,"revision":1}`, 400)
	call(t, h, "POST", "/updates", `{"mode":"update","scoringVersion":7,"revision":1,"path":"dilmeter.db"}`, 400)
	call(t, h, "POST", "/updates", `{"mode":"update","scoringVersion":7,"revision":1} {}`, 400)
	v = call(t, h, "POST", "/updates", `{"mode":"update","scoringVersion":7,"revision":1}`, 201)
	op := v["operation"].(string)
	now = now.Add(lease)
	call(t, h, "DELETE", "/updates/"+op, "", 409)
	call(t, h, "POST", "/updates", `{"mode":"update","scoringVersion":7,"revision":1}`, 201)
}
func TestFileSessions(t *testing.T) {
	dir := t.TempDir()
	f := FileSessions{dir}
	ctx := context.Background()
	id := "session-a.ndjson"
	raw := `{"EventId":9999,"summary":{"name":"Synthetic","startTime":1790000000,"recordingId":"recording-00000000000000000000000000000001"}}` + "\n{}\n"
	path := filepath.Join(dir, id)
	if err := os.WriteFile(path, []byte(raw), 0600); err != nil {
		t.Fatal(err)
	}
	stamp := time.UnixMilli(1790000012345)
	if err := os.Chtimes(path, stamp, stamp); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "live-session.ndjson"), []byte("not parsed"), 0600); err != nil {
		t.Fatal(err)
	}
	s, err := f.Lookup(ctx, id)
	if err != nil || s.RecordingStartMs != 1790000000000 || s.RecordingID == nil || s.SessionName != "Synthetic" || s.Signature != fmt.Sprintf(`[%q,1790000000,null,%d,1790000012345]`, id, len(raw)) {
		t.Fatal(s, err)
	}
	list, err := f.Inventory(ctx)
	if err != nil || len(list) != 1 {
		t.Fatal(list, err)
	}
	if _, err = f.Lookup(ctx, "../session-a.ndjson"); err == nil {
		t.Fatal("path traversal")
	}
	if _, err = f.Lookup(ctx, "live-session.ndjson"); err == nil {
		t.Fatal("live file")
	}
	legacy := "2026-11-01_01-00-00_Synthetic.ndjson"
	if err = os.WriteFile(filepath.Join(dir, legacy), []byte("{}\n"), 0600); err != nil {
		t.Fatal(err)
	}
	s, err = f.Lookup(ctx, legacy)
	if err != nil || s.RecordingID != nil || s.SessionName != "Synthetic" {
		t.Fatal(s, err)
	}
	if err = os.WriteFile(filepath.Join(dir, "broken.ndjson"), []byte("not json"), 0600); err != nil {
		t.Fatal(err)
	}
	if _, err = f.Inventory(ctx); err == nil {
		t.Fatal("unreadable inventory silently skipped")
	}
	if absent, err := f.Absent(ctx, "broken.ndjson"); err != nil || absent {
		t.Fatal(absent, err)
	}
	if err = os.Remove(path); err != nil {
		t.Fatal(err)
	}
	if absent, err := f.Absent(ctx, id); err != nil || !absent {
		t.Fatal(absent, err)
	}
	if _, err := (FileSessions{filepath.Join(dir, "missing")}).Absent(ctx, id); err == nil {
		t.Fatal("missing directory treated as deletions")
	}
}
