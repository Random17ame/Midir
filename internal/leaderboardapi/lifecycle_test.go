package leaderboardapi

import (
	"os"
	"path/filepath"
	"testing"
)

func TestLifecycleRefusesUnknownFileAndGuardsRecovery(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "leaderboards.db")
	if e := os.WriteFile(path, []byte("foreign/unknown bytes"), 0600); e != nil {
		t.Fatal(e)
	}
	reason := ""
	l, e := NewLifecycle(dir, nil, func() string { return reason }, nil)
	if e != nil {
		t.Fatal(e)
	}
	defer l.Close()
	s := call(t, l, "GET", "/status", "", 200)
	if s["storageAvailable"] != false || s["recoveryAvailable"] != false {
		t.Fatal(s)
	}
	reason = "Save or clear the current live session"
	v := call(t, l, "POST", "/recovery", `{"confirm":true}`, 409)
	if v["code"] != "live_session" {
		t.Fatal(v)
	}
	reason = ""
	call(t, l, "POST", "/recovery", `{"confirm":false}`, 400)
	v = call(t, l, "POST", "/recovery", `{"confirm":true}`, 503)
	if v["code"] != "recovery_unsafe" {
		t.Fatal(v)
	}
	b, e := os.ReadFile(path)
	if e != nil || string(b) != "foreign/unknown bytes" {
		t.Fatal(b, e)
	}
	if e = l.Close(); e != nil {
		t.Fatal(e)
	}
	call(t, l, "GET", "/status", "", 503)
}
