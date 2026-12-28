package reportshare

import (
	"archive/zip"
	"bytes"
	"io"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
)

type transportFunc func(*http.Request) (*http.Response, error)

func (f transportFunc) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }
func TestReportShare(t *testing.T) {
	const url = "https://midir.example.workers.dev"
	secret := strings.Repeat("a", 64)
	count := 0
	s := &service{path: filepath.Join(t.TempDir(), "share-links.json"), port: "8030", busy: make(chan struct{}, 1)}
	s.client = &http.Client{Transport: transportFunc(func(r *http.Request) (*http.Response, error) {
		count++
		if r.Header.Get("Authorization") != "Bearer "+secret || r.URL.String() != url+"/api/reports" {
			t.Fatal("unexpected upload target or credential")
		}
		if r.Header.Get("X-Report-Filename") != "Report.html" {
			t.Fatal("filename not forwarded")
		}
		b, _ := io.ReadAll(r.Body)
		if string(b) != "<!doctype html>" {
			t.Fatal("report body changed")
		}
		return &http.Response{StatusCode: 201, Header: make(http.Header), Body: io.NopCloser(strings.NewReader(`{"id":"fixture"}`))}, nil
	})}
	call := func(method, path, body string, lan bool, origin string) *httptest.ResponseRecorder {
		host, peer := "localhost:8030", "127.0.0.1:9000"
		if lan {
			host, peer = "192.168.1.1:8030", "192.168.1.2:9000"
		}
		r := httptest.NewRequest(method, "http://"+host+"/api/share-links/"+path, strings.NewReader(body))
		r.RemoteAddr = peer
		r.Header.Set("X-Midir-Share", "1")
		r.Header.Set("Origin", origin)
		r.Header.Set("X-Report-Filename", "Report.html")
		w := httptest.NewRecorder()
		s.serve(w, r)
		return w
	}
	if w := call("GET", "setup", "", false, ""); w.Code != 200 {
		t.Fatal(w.Code)
	} else {
		z, e := zip.NewReader(bytes.NewReader(w.Body.Bytes()), int64(w.Body.Len()))
		if e != nil || len(z.File) < 4 {
			t.Fatal("setup package missing")
		}
	}
	// The dashboard setup uses precisely the same public source as the ZIP.
	z, err := zip.NewReader(bytes.NewReader(setupArchive), int64(len(setupArchive)))
	if err != nil {
		t.Fatal(err)
	}
	var expected []byte
	for _, f := range z.File {
		if f.Name == "worker.mjs" {
			r, err := f.Open()
			if err != nil {
				t.Fatal(err)
			}
			expected, err = io.ReadAll(r)
			r.Close()
			if err != nil {
				t.Fatal(err)
			}
		}
	}
	if len(expected) == 0 {
		t.Fatal("missing Worker source")
	}
	if w := call("GET", "worker-code", "", false, ""); w.Code != 200 || !bytes.Equal(w.Body.Bytes(), expected) || !strings.HasPrefix(w.Header().Get("Content-Type"), "text/plain") {
		t.Fatal("incorrect dashboard code")
	}
	if w := call("GET", "worker-code", "", false, "https://attacker.invalid"); w.Code != 403 {
		t.Fatal("cross-origin code request permitted")
	}

	cfg := `{"url":"` + url + `","key":"` + secret + `","lan":false}`
	if w := call("POST", "config", cfg, true, ""); w.Code != 403 {
		t.Fatal("LAN management permitted")
	}
	if w := call("POST", "config", cfg, false, ""); w.Code != 200 {
		t.Fatal(w.Code, w.Body.String())
	}
	if w := call("GET", "config", "", true, ""); w.Code != 200 || strings.Contains(w.Body.String(), secret) {
		t.Fatal("credential disclosed")
	}
	if w := call("POST", "reports", "<!doctype html>", true, ""); w.Code != 403 || count != 0 {
		t.Fatal("LAN opt-in bypassed")
	}
	if w := call("POST", "reports", "<!doctype html>", false, "https://attacker.invalid"); w.Code != 403 || count != 0 {
		t.Fatal("cross-origin upload permitted")
	}
	if w := call("POST", "config", `{"url":"`+url+`","key":"","lan":true}`, false, ""); w.Code != 200 {
		t.Fatal("retain key failed")
	}
	if w := call("POST", "reports", "<!doctype html>", true, ""); w.Code != 201 || count != 1 {
		t.Fatal(w.Code, w.Body.String())
	}
	if w := call("POST", "config", `{"url":"https://example.invalid","key":"`+secret+`"}`, false, ""); w.Code != 400 {
		t.Fatal("arbitrary service URL accepted")
	}
}


// The local proxy must preserve the exact batch body and media type.
func TestBatchReportShareProxy(t *testing.T) {
	const worker = "https://midir.example.workers.dev"
	key := strings.Repeat("a", 64)
	s := &service{path: filepath.Join(t.TempDir(), "share-links.json"), port: "8030", busy: make(chan struct{}, 1)}
	if err := s.save(config{URL: worker, Key: key}); err != nil {
		t.Fatal(err)
	}
	payload := []byte{'P', 'K', 3, 4, 0, 255}
	s.client = &http.Client{Transport: transportFunc(func(r *http.Request) (*http.Response, error) {
		b, err := io.ReadAll(r.Body)
		if err != nil || !bytes.Equal(b, payload) || r.Header.Get("Content-Type") != "application/zip" ||
			r.Header.Get("Authorization") != "Bearer "+key || r.Header.Get("X-Report-Filename") != "Batch.zip" {
			t.Fatal("bundle transport changed upload metadata or bytes")
		}
		return &http.Response{StatusCode: 201, Header: make(http.Header), Body: io.NopCloser(strings.NewReader(`{"reportCount":2}`))}, nil
	})}
	r := httptest.NewRequest("POST", "http://localhost:8030/api/share-links/reports", bytes.NewReader(payload))
	r.RemoteAddr = "127.0.0.1:9000"
	r.Header.Set("X-Midir-Share", "1")
	r.Header.Set("Content-Type", "application/zip")
	r.Header.Set("X-Report-Filename", "Batch.zip")
	w := httptest.NewRecorder()
	s.serve(w, r)
	if w.Code != 201 || cleanHistoryFilename("Batch.zip") != "Batch.zip" {
		t.Fatal("batch upload failed", w.Code, w.Body.String())
	}
}
