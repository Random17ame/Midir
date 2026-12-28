package discordshare

import (
	"archive/zip"
	"bytes"
	"encoding/json"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
)

type transportFunc func(*http.Request) (*http.Response, error)

func (f transportFunc) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

const fixtureURL = "https://discord.com/api/webhooks/123456789012345678/abcdefghijklmnopqrstuvwxyz0123456789"

func TestLocalAuthorization(t *testing.T) {
	s := service{port: "8030"}
	for _, tc := range []struct {
		peer, host, path, method, origin, site, header string
		want                                           bool
	}{
		{"127.0.0.1:9999", "localhost:8030", "destinations", "POST", "http://localhost:8030", "same-origin", "1", true},
		{"192.168.1.10:9999", "192.168.1.1:8030", "destinations", "GET", "", "same-origin", "1", true},
		{"192.168.1.10:9999", "192.168.1.1:8030", "send", "POST", "http://192.168.1.1:8030", "same-origin", "1", true},
		{"192.168.1.10:9999", "192.168.1.1:8030", "destinations", "POST", "http://192.168.1.1:8030", "same-origin", "1", false},
		{"192.168.1.10:9999", "192.168.1.1:8030", "destinations", "DELETE", "", "same-origin", "1", false},
		{"192.168.1.10:9999", "192.168.1.1:8030", "test", "POST", "", "same-origin", "1", false},
		{"8.8.8.8:9999", "192.168.1.1:8030", "send", "POST", "", "", "1", false},
		{"127.0.0.1:9999", "attacker.example:8030", "send", "POST", "", "same-origin", "1", false},
		{"127.0.0.1:9999", "localhost:8030", "send", "POST", "https://attacker.example", "cross-site", "1", false},
		{"127.0.0.1:9999", "localhost:8030", "send", "POST", "", "", "", false},
	} {
		r := httptest.NewRequest(tc.method, "http://"+tc.host+"/api/discord/"+tc.path, nil)
		r.RemoteAddr = tc.peer
		r.Header.Set("X-Midir-Discord", tc.header)
		r.Header.Set("Origin", tc.origin)
		r.Header.Set("Sec-Fetch-Site", tc.site)
		if got := s.authorized(r); got != tc.want {
			t.Errorf("%s %s %s got %v", tc.peer, tc.method, tc.path, got)
		}
	}
}
func TestWebhookURL(t *testing.T) {
	if _, ok := validURL(fixtureURL); !ok {
		t.Fatal("valid URL rejected")
	}
	for _, bad := range []string{strings.Replace(fixtureURL, "https:", "http:", 1), strings.Replace(fixtureURL, "discord.com", "discord.com.evil.test", 1), strings.Replace(fixtureURL, "discord.com", "discord.com@evil.test", 1), fixtureURL + "?wait=true", fixtureURL + "#secret", strings.Replace(fixtureURL, "discord.com", "discord.com:443", 1), "https://127.0.0.1/api/webhooks/123456789012345678/abcdefghijklmnopqrstuvwxyz0123456789"} {
		if _, ok := validURL(bad); ok {
			t.Errorf("accepted unsafe URL %s", bad)
		}
	}
}
func TestDestinationAndDelivery(t *testing.T) {
	s := &service{port: "8030", path: filepath.Join(t.TempDir(), "discord-webhooks.json"), busy: make(chan struct{}, 1)}
	count := 0
	var resultCode = 200
	s.client = &http.Client{Transport: transportFunc(func(r *http.Request) (*http.Response, error) {
		count++
		if r.URL.String() != fixtureURL+"?wait=true" {
			t.Fatal("unexpected endpoint")
		}
		var payload map[string]any
		if strings.HasPrefix(r.Header.Get("Content-Type"), "multipart/") {
			mr, e := r.MultipartReader()
			if e != nil {
				t.Fatal(e)
			}
			p, e := mr.NextPart()
			if e != nil || p.FormName() != "payload_json" {
				t.Fatal("missing payload")
			}
			if json.NewDecoder(p).Decode(&payload) != nil {
				t.Fatal("bad payload")
			}
			p.Close()
			p, e = mr.NextPart()
			if e != nil || p.FormName() != "files[0]" || p.FileName() != "Bri.zip" {
				t.Fatal("missing attachment")
			}
			b, _ := io.ReadAll(p)
			zr, e := zip.NewReader(bytes.NewReader(b), int64(len(b)))
			if e != nil || len(zr.File) != 1 || zr.File[0].Name != "report.html" {
				t.Fatal("invalid attached archive")
			}
			p.Close()
			if !strings.Contains(payload["embeds"].([]any)[0].(map[string]any)["description"].(string), "G1") {
				t.Fatal("missing clear summary")
			}
		} else {
			if json.NewDecoder(r.Body).Decode(&payload) != nil {
				t.Fatal("invalid test payload")
			}
		}
		if len(payload["allowed_mentions"].(map[string]any)["parse"].([]any)) != 0 {
			t.Fatal("mentions enabled")
		}
		return &http.Response{StatusCode: resultCode, Body: io.NopCloser(strings.NewReader(`{}`)), Header: make(http.Header)}, nil
	})}
	call := func(method, path string, body io.Reader, ct string, lan bool) *httptest.ResponseRecorder {
		host := "localhost:8030"
		peer := "127.0.0.1:9999"
		if lan {
			host = "192.168.1.1:8030"
			peer = "192.168.1.2:9999"
		}
		r := httptest.NewRequest(method, "http://"+host+"/api/discord/"+path, body)
		r.RemoteAddr = peer
		r.Header.Set("X-Midir-Discord", "1")
		r.Header.Set("Content-Type", ct)
		w := httptest.NewRecorder()
		s.serve(w, r)
		return w
	}
	w := call("POST", "destinations", strings.NewReader(`{"name":"Party Reports","url":"`+fixtureURL+`"}`), "application/json", false)
	if w.Code != 200 || strings.Contains(w.Body.String(), fixtureURL) {
		t.Fatal(w.Code, w.Body.String())
	}
	var ds []publicDestination
	if json.Unmarshal(w.Body.Bytes(), &ds) != nil || len(ds) != 1 {
		t.Fatal("invalid destinations")
	}
	id := ds[0].ID
	w = call("GET", "destinations", nil, "", true)
	if w.Code != 200 || strings.Contains(w.Body.String(), "webhooks/") {
		t.Fatal("LAN credential exposure")
	}
	if call("POST", "test?id="+id, nil, "", true).Code != 403 {
		t.Fatal("LAN test accepted")
	}
	if call("POST", "test?id="+id, nil, "", false).Code != 200 {
		t.Fatal("test failed")
	}
	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)
	f, _ := zw.Create("report.html")
	f.Write([]byte("<html>Report</html>"))
	zw.Close()
	send := func(data []byte) *httptest.ResponseRecorder {
		var body bytes.Buffer
		mw := multipart.NewWriter(&body)
		mw.WriteField("title", "Bri Leith")
		mw.WriteField("description", "✅ G1\nPlayer A")
		mw.WriteField("message", "")
		p, _ := mw.CreateFormFile("file", "Bri.zip")
		p.Write(data)
		mw.Close()
		return call("POST", "send?id="+id, &body, mw.FormDataContentType(), true)
	}
	if w = send(buf.Bytes()); w.Code != 200 {
		t.Fatal(w.Code, w.Body.String())
	}
	if count != 2 {
		t.Fatal("unexpected send count")
	}
	if w = send([]byte("not zip")); w.Code != 400 || count != 2 {
		t.Fatal("invalid ZIP sent")
	}
	resultCode = 413
	if w = send(buf.Bytes()); w.Code != 502 || !strings.Contains(w.Body.String(), "size") || strings.Contains(w.Body.String(), fixtureURL) {
		t.Fatal("bad size handling")
	}
	if w = call("DELETE", "destinations?id="+id, nil, "", false); w.Code != 200 || w.Body.String() != "[]\n" {
		t.Fatal("remove failed", w.Body.String())
	}
}
