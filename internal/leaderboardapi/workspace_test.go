package leaderboardapi

import (
	"context"
	"fmt"
	db "github.com/Marcentus/Midir/internal/leaderboarddb"
	"testing"
	"time"
)

type fakeWorkspace struct {
	*fakeRepo
	primary             *fakeRepo
	closed, failPublish bool
}

func (w *fakeWorkspace) Close() error { w.closed = true; return nil }
func (w *fakeWorkspace) Publish(_ context.Context, expected, staged int64, allowed func() bool) (int64, error) {
	if !allowed() {
		return 0, db.ErrPublicationInterrupted
	}
	if w.closed || w.failPublish {
		return 0, fmt.Errorf("publication failed")
	}
	if w.primary.revision != expected || w.revision != staged {
		return 0, db.ErrRevision
	}
	w.primary.rows = w.rows
	w.primary.order = w.order
	w.primary.revision++
	return w.primary.revision, nil
}
func (f *fakeRepo) RecordingSnapshot(_ context.Context, id string, expected int64) (db.Recording, error) {
	if f.revision != expected {
		return db.Recording{}, db.ErrRevision
	}
	r, ok := f.rows[id]
	if !ok {
		return r, fmt.Errorf("not found")
	}
	return r, nil
}
func TestStagedWorkspaces(t *testing.T) {
	ctx := context.Background()
	a, b := source("session-a.ndjson", 100), source("session-b.ndjson", 100)
	primary := &fakeRepo{rows: map[string]db.Recording{}}
	files := &fakeFiles{sources: []Source{b, a}}
	reason := ""
	api := New(primary, files, func() string { return reason }, []string{"Alchemic Sharpshooter"})
	defer api.Close()
	var last *fakeWorkspace
	api.EnableWorkspaces(func(context.Context) (Workspace, error) {
		last = &fakeWorkspace{fakeRepo: &fakeRepo{rows: map[string]db.Recording{}}, primary: primary}
		return last, nil
	})
	h := api.Handler()
	begin := func(mode string, rev int64, extra string) string {
		return "/updates/" + call(t, h, "POST", "/updates", fmt.Sprintf(`{"mode":%q,"scoringVersion":7,"revision":%d%s}`, mode, rev, extra), 201)["operation"].(string)
	}
	put := func(path string, s Source, rev int64, want int) {
		call(t, h, "PUT", path+"/recordings/"+s.SessionID, submitBody(s, rev, []db.Record{score(s)}), want)
	}
	finish := func(path string, rev int64, want int) map[string]any {
		return call(t, h, "POST", path+"/finish", fmt.Sprintf(`{"revision":%d}`, rev), want)
	}
	// Migration follows client cache insertion order, not saved-list order.
	path := begin("import", 0, "")
	put(path, a, 0, 200)
	finish(path, 1, 409)
	put(path, b, 1, 200)
	if primary.revision != 0 || len(primary.rows) != 0 {
		t.Fatal("partial import leaked")
	}
	if v := finish(path, 2, 200); v["complete"] != true || primary.revision != 1 || primary.order[0] != a.SessionID || !last.closed {
		t.Fatal(v, primary)
	}
	call(t, h, "POST", "/updates", `{"mode":"import","scoringVersion":7,"revision":1}`, 409)
	// Cancelled rebuild leaves primary as-is; planned order enforced.
	path = begin("rebuild", 1, "")
	put(path, a, 0, 409)
	put(path, b, 0, 200)
	call(t, h, "DELETE", path, "", 200)
	if !last.closed || primary.revision != 1 || primary.order[0] != a.SessionID {
		t.Fatal("cancelled rebuild changed primary")
	}
	path = begin("rebuild", 1, "")
	put(path, b, 0, 200)
	put(path, a, 1, 200)
	last.failPublish = true
	finish(path, 2, 503)
	if primary.revision != 1 || primary.order[0] != a.SessionID {
		t.Fatal("failed publication changed primary")
	}
	call(t, h, "DELETE", path, "", 200)
	// Changed inventory prevents publication, even after every upload.
	path = begin("rebuild", 1, "")
	put(path, b, 0, 200)
	put(path, a, 1, 200)
	files.sources = []Source{source(b.SessionID, 200), a}
	v := finish(path, 2, 200)
	if v["complete"] != false || !last.closed || primary.revision != 1 {
		t.Fatal(v)
	}
	// Range uses the verified current file for one row and reuses the other.
	b2 := files.sources[0]
	path = begin("range", 1, `,"fromMs":1790000000000,"throughExclusiveMs":1790000000001`)
	put(path, b2, 0, 200)
	call(t, h, "PUT", path+"/recordings/"+a.SessionID, fmt.Sprintf(`{"revision":1,"scoringVersion":7,"signature":%q,"reuse":true}`, a.Signature), 200)
	v = finish(path, 2, 200)
	token := v["range"].(string)
	rangeRepo := last
	if rangeRepo.order[0] != b.SessionID || primary.revision != 1 || primary.rows[b.SessionID].Signature != b.Signature || last.closed {
		t.Fatal("range altered primary or ordering")
	}
	q := "?arcana=Mixed&category=without-time-shift&range=" + token
	reason = "unsaved fight"
	if v = call(t, h, "GET", "/rankings"+q, "", 200); v["scope"] != "historical-workspace" {
		t.Fatal(v)
	}
	call(t, h, "GET", "/history"+q+"&durationMs=30000&playerKey=player+a", "", 200)
	call(t, h, "GET", "/rankings"+q+"&fromMs=1", "", 400)
	call(t, h, "POST", "/updates", `{"mode":"rebuild","scoringVersion":7,"revision":1}`, 409)
	reason = ""
	// A new staged operation interrupted by combat does not destroy the prior range.
	path = begin("rebuild", 1, "")
	put(path, b2, 0, 200)
	reason = "combat"
	put(path, a, 1, 409)
	reason = ""
	if !last.closed || rangeRepo.closed || primary.revision != 1 {
		t.Fatal("interruption mishandled")
	}
	call(t, h, "DELETE", "/ranges/"+token, "", 200)
	call(t, h, "GET", "/rankings"+q, "", 409)
	// Empty range is valid and never prunes all-time; expiration releases it.
	now := time.Unix(100, 0)
	api.now = func() time.Time { return now }
	path = begin("range", 1, `,"fromMs":1790000000001`)
	v = finish(path, 0, 200)
	token = v["range"].(string)
	now = now.Add(lease)
	call(t, h, "GET", "/rankings?arcana=Mixed&category=without-time-shift&range="+token, "", 409)
	if !last.closed || primary.revision != 1 {
		t.Fatal("expired range")
	}
	// Successful rebuild replaces primary once; stale primary revision cannot publish.
	path = begin("rebuild", 1, "")
	put(path, b2, 0, 200)
	put(path, a, 1, 200)
	primary.revision++
	finish(path, 2, 409)
	call(t, h, "DELETE", path, "", 200)
	path = begin("rebuild", 2, "")
	put(path, b2, 0, 200)
	put(path, a, 1, 200)
	v = finish(path, 2, 200)
	if primary.revision != 3 || primary.order[0] != b.SessionID || primary.rows[b.SessionID].Signature != b2.Signature {
		t.Fatal(v, primary)
	}
	if _, _, err := primary.Status(ctx); err != nil {
		t.Fatal(err)
	}
}
