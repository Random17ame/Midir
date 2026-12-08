package main

import (
	"context"
	"encoding/json"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
)

func TestSessionLibraryRuntimeRoute(t *testing.T) {
	ctx := context.Background()
	root := t.TempDir()
	sm, err := NewSessionManager(filepath.Join(root, "logs"), false)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = sm.StartLiveSession(); err != nil {
		t.Fatal(err)
	}
	if err = sm.openSessionLibrary(ctx, root); err != nil {
		t.Fatal(err)
	}
	defer sm.sessionLibrary.Close()
	pub := &eventPublisher{aggregator: NewAggregator()}
	router := sessionRouter(sm, pub)
	put := func(id, name string) {
		t.Helper()
		raw := []byte(`{"EventId":9999,"summary":{"name":"` + name + `","startTime":1790000000,"players":[{"name":"Player A","arcanaName":"Harmonic Saint","skillUses":[{"damage":500}]}]}}` + "\n{}\n")
		if err := os.WriteFile(filepath.Join(sm.logDirectory, id), raw, 0600); err != nil {
			t.Fatal(err)
		}
	}
	request := func(path string, dest any) {
		t.Helper()
		w := httptest.NewRecorder()
		router.ServeHTTP(w, httptest.NewRequest("GET", path, nil))
		if w.Code != 200 {
			t.Fatalf("%d %s", w.Code, w.Body.String())
		}
		if err := json.Unmarshal(w.Body.Bytes(), dest); err != nil {
			t.Fatal(err)
		}
	}
	put("session-a.ndjson", "First")
	var result sessionCatalogResponse
	request("/catalog", &result)
	if result.State != "current" || len(result.Sessions) != 1 || len(result.Sessions[0].Summary.Players[0].SkillUses) != 0 {
		t.Fatal(result)
	}
	pub.aggregator.encounterStartTime = 1790000000
	request("/catalog", &result)
	if result.State != "current" || len(result.Sessions) != 1 {
		t.Fatal(result)
	}
	put("session-b.ndjson", "Second")
	request("/catalog", &result)
	if result.State != "stale" || len(result.Sessions) != 1 {
		t.Fatal(result)
	}
	var strict []*Session
	request("/", &strict)
	if len(strict) != 2 {
		t.Fatal(strict)
	}
	pub.aggregator.Clear()
	request("/catalog", &result)
	if result.State != "current" || len(result.Sessions) != 2 {
		t.Fatal(result)
	}
	if err = sm.sessionLibrary.Close(); err != nil {
		t.Fatal(err)
	}
	request("/catalog", &result)
	if result.State != "fallback" || len(result.Sessions) != 2 {
		t.Fatal(result)
	}
}
