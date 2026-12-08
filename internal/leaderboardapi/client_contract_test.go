package leaderboardapi

import (
	"context"
	db "github.com/Marcentus/Midir/internal/leaderboarddb"
	"testing"
)

func TestClientCatalogAndRangeRescan(t *testing.T) {
	s := source("session-a.ndjson", 100)
	repo := &fakeRepo{rows: map[string]db.Recording{s.SessionID: {SessionID: s.SessionID, Signature: s.Signature, RecordingStartMs: s.RecordingStartMs, Records: []db.Record{score(s)}}}, order: []string{s.SessionID}, revision: 1}
	reason := ""
	api := New(repo, &fakeFiles{sources: []Source{s}}, func() string { return reason }, []string{"Alchemic Sharpshooter"})
	defer api.Close()
	api.EnableWorkspaces(func(context.Context) (Workspace, error) {
		return &fakeWorkspace{fakeRepo: &fakeRepo{rows: map[string]db.Recording{}}, primary: repo}, nil
	})
	h := api.Handler()
	call(t, h, "GET", "/catalog", "", 400)
	call(t, h, "GET", "/catalog?revision=0", "", 409)
	v := call(t, h, "GET", "/catalog?revision=1", "", 200)
	if len(v["entries"].([]any)) != 1 {
		t.Fatal(v)
	}
	call(t, h, "GET", "/catalog?revision=1&range=invalid", "", 409)
	call(t, h, "POST", "/updates", `{"mode":"update","scoringVersion":7,"revision":1,"rescanRange":true}`, 400)
	v = call(t, h, "POST", "/updates", `{"mode":"range","scoringVersion":7,"revision":1,"fromMs":1,"rescanRange":true}`, 201)
	if len(v["reusable"].(map[string]any)) != 0 {
		t.Fatal(v)
	}
	token := v["operation"].(string)
	v = call(t, h, "GET", "/status", "", 200)
	if v["updateAllowed"] != false || v["liveSessionReason"] != "" {
		t.Fatal(v)
	}
	reason = "unsaved encounter"
	v = call(t, h, "GET", "/status", "", 200)
	if v["liveSessionReason"] != reason {
		t.Fatal(v)
	}
	reason = ""
	call(t, h, "PUT", "/updates/"+token+"/recordings/"+s.SessionID, submitBody(s, 0, []db.Record{}), 200)
	call(t, h, "POST", "/updates/"+token+"/finish", `{"revision":1}`, 200)
	v = call(t, h, "GET", "/catalog?revision=1&range="+token, "", 200)
	if len(v["entries"].([]any)) != 1 || len(repo.rows[s.SessionID].Records) != 1 {
		t.Fatal(v)
	}
}

func TestExplicitTargetedRescan(t *testing.T) {
	s := source("session-a.ndjson", 100)
	repo := &fakeRepo{rows: map[string]db.Recording{s.SessionID: {SessionID: s.SessionID, Signature: s.Signature, RecordingStartMs: s.RecordingStartMs, Records: []db.Record{score(s)}}}, order: []string{s.SessionID}, revision: 1}
	api := New(repo, &fakeFiles{sources: []Source{s}}, func() string { return "" }, []string{"Alchemic Sharpshooter"})
	defer api.Close()
	h := api.Handler()
	call(t, h, "POST", "/updates", `{"mode":"update","scoringVersion":7,"revision":1,"rescanRecordings":["../dilmeter.db"]}`, 400)
	call(t, h, "POST", "/updates", `{"mode":"range","scoringVersion":7,"revision":1,"fromMs":1,"rescanRecordings":["session-a.ndjson"]}`, 400)
	v := call(t, h, "POST", "/updates", `{"mode":"update","scoringVersion":7,"revision":1}`, 201)
	if len(v["recordings"].([]any)) != 0 {
		t.Fatal(v)
	}
	call(t, h, "DELETE", "/updates/"+v["operation"].(string), "", 200)
	v = call(t, h, "POST", "/updates", `{"mode":"update","scoringVersion":7,"revision":1,"rescanRecordings":["session-a.ndjson"]}`, 201)
	if len(v["recordings"].([]any)) != 1 {
		t.Fatal(v)
	}
	token := v["operation"].(string)
	call(t, h, "PUT", "/updates/"+token+"/recordings/"+s.SessionID, submitBody(s, 1, []db.Record{}), 200)
	call(t, h, "POST", "/updates/"+token+"/finish", `{"revision":2}`, 200)
	if len(repo.rows[s.SessionID].Records) != 0 {
		t.Fatal("rejected record not replaced")
	}
}
