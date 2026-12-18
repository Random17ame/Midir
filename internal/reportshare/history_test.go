package reportshare

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestActiveShareHistory(t *testing.T) {
	const base = "https://midir.example.workers.dev"
	id, old := strings.Repeat("a", 48), strings.Repeat("b", 48)
	expires := time.Now().Add(24 * time.Hour).UnixMilli()
	row := func(id string, expiry int64) string {
		return fmt.Sprintf(`{"id":%q,"url":%q,"title":"Bri Leith · 5 Players","expires":%d}`, id, base+"/r/"+id, expiry)
	}
	cfg := config{URL: base, Key: strings.Repeat("c", 64), LAN: true}
	s := &service{path: filepath.Join(t.TempDir(), "share-links.json"), port: "8030", busy: make(chan struct{}, 1)}
	if err := s.save(cfg); err != nil {
		t.Fatal(err)
	}
	remoteRows := "[" + row(old, expires) + "]"
	s.client = &http.Client{Transport: transportFunc(func(r *http.Request) (*http.Response, error) {
		if r.Header.Get("Authorization") != "Bearer "+cfg.Key {
			t.Fatal("missing auth")
		}
		body, status := remoteRows, 200
		switch r.Method {
		case "POST":
			body, status = row(id, expires), 201
			remoteRows = "[" + row(id, expires) + "," + row(old, expires) + "]"
		case "DELETE":
			body = `{"revoked":true}`
			remoteRows = "[" + row(old, expires) + "]"
		}
		return &http.Response{StatusCode: status, Header: make(http.Header), Body: io.NopCloser(strings.NewReader(body))}, nil
	})}
	call := func(s *service, method, path string, lan bool) *httptest.ResponseRecorder {
		host, peer := "localhost:8030", "127.0.0.1:9000"
		if lan {
			host, peer = "192.168.1.1:8030", "192.168.1.2:9000"
		}
		r := httptest.NewRequest(method, "http://"+host+"/api/share-links/"+path, strings.NewReader("<!doctype html>"))
		r.RemoteAddr = peer
		r.Header.Set("X-Midir-Share", "1")
		r.Header.Set("X-Report-Filename", "12%2014%2026%20Bri%20Leith.html")
		w := httptest.NewRecorder()
		s.serve(w, r)
		return w
	}
	if w := call(s, "POST", "reports", true); w.Code != 201 {
		t.Fatal(w.Code, w.Body.String())
	}
	// A fresh service instance models host restart. Older/bot links are still visible.
	restarted := &service{path: s.path, port: s.port, busy: make(chan struct{}, 1), client: s.client}
	if w := call(restarted, "GET", "reports", false); w.Code != 200 {
		t.Fatal(w.Code, w.Body.String())
	} else {
		var rows []map[string]any
		if err := json.Unmarshal(w.Body.Bytes(), &rows); err != nil {
			t.Fatal(err)
		}
		if len(rows) != 2 || rows[0]["filename"] != "12 14 26 Bri Leith.html" || rows[1]["filename"] != nil || strings.Contains(w.Body.String(), cfg.Key) {
			t.Fatal(rows)
		}
	}
	if w := call(restarted, "GET", "reports", true); w.Code != 403 {
		t.Fatal("LAN listing permission changed")
	}
	if w := call(restarted, "DELETE", "reports?id="+id, false); w.Code != 200 {
		t.Fatal(w.Code)
	}
	if w := call(restarted, "GET", "reports", false); w.Code != 200 || strings.Contains(w.Body.String(), id) || !strings.Contains(w.Body.String(), old) {
		t.Fatal(w.Code, w.Body.String())
	}
	if len(restarted.history()) != 0 {
		t.Fatal("revoked metadata retained")
	}
	restarted.recordHistory(cfg, []byte(row(id, time.Now().Add(-time.Second).UnixMilli())), "expired.html")
	if len(restarted.history()) != 0 {
		t.Fatal("expired metadata retained")
	}
}
