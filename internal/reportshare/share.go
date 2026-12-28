// Package reportshare proxies explicit HTML or ZIP uploads to a user's dedicated Worker.
package reportshare

import (
	"archive/zip"
	"bytes"
	_ "embed"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"time"
)

//go:embed setup.zip
var setupArchive []byte

const maxBytes = 48 << 20

var serviceURL = regexp.MustCompile(`^https://[a-z0-9][a-z0-9-]{0,62}\.[a-z0-9][a-z0-9-]{0,62}\.workers\.dev$`)
var shareID = regexp.MustCompile(`^[a-f0-9]{48}$`)
var uploadKey = regexp.MustCompile(`^[a-zA-Z0-9_-]{32,128}$`)

type config struct {
	URL string `json:"url"`
	Key string `json:"key"`
	LAN bool   `json:"lan"`
}
type service struct {
	path, port string
	mu         sync.Mutex
	busy       chan struct{}
	client     *http.Client
}

func Wrap(next http.Handler, path string, port int) http.Handler {
	tr := http.DefaultTransport.(*http.Transport).Clone()
	tr.Proxy = nil
	s := &service{path: path, port: fmt.Sprint(port), busy: make(chan struct{}, 1), client: &http.Client{Transport: tr, Timeout: 3 * time.Minute, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.HasPrefix(r.URL.Path, "/api/share-links/") {
			s.serve(w, r)
			return
		}
		next.ServeHTTP(w, r)
	})
}
func local(ip net.IP) bool {
	return ip != nil && (ip.IsLoopback() || ip.IsPrivate() || ip.IsLinkLocalUnicast())
}
func (s *service) access(r *http.Request) (bool, bool) {
	peer, _, e := net.SplitHostPort(r.RemoteAddr)
	if e != nil || !local(net.ParseIP(peer)) {
		return false, false
	}
	host, port, e := net.SplitHostPort(r.Host)
	if e != nil || port != s.port || (host != "localhost" && !local(net.ParseIP(host))) {
		return false, false
	}
	if r.Header.Get("X-Midir-Share") != "1" {
		return false, false
	}
	if o := r.Header.Get("Origin"); o != "" && o != "http://"+r.Host {
		return false, false
	}
	if f := r.Header.Get("Sec-Fetch-Site"); f != "" && f != "same-origin" && f != "none" {
		return false, false
	}
	return true, net.ParseIP(peer).IsLoopback() && (host == "localhost" || net.ParseIP(host).IsLoopback())
}
func (s *service) load() (config, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	var c config
	b, e := os.ReadFile(s.path)
	if os.IsNotExist(e) {
		return c, nil
	}
	if e != nil {
		return c, e
	}
	e = json.Unmarshal(b, &c)
	return c, e
}
func (s *service) save(c config) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	b, e := json.Marshal(c)
	if e != nil {
		return e
	}
	f, e := os.CreateTemp(filepath.Dir(s.path), ".share-links-*")
	if e != nil {
		return e
	}
	defer os.Remove(f.Name())
	_, e = f.Write(b)
	ce := f.Close()
	if e != nil {
		return e
	}
	if ce != nil {
		return ce
	}
	return os.Rename(f.Name(), s.path)
}
func reply(w http.ResponseWriter, status int, data any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(data)
}
func fail(w http.ResponseWriter, status int, msg string) {
	reply(w, status, map[string]string{"error": msg})
}
func (s *service) serve(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	ok, host := s.access(r)
	if !ok {
		fail(w, 403, "Share Links requires a local Midir browser.")
		return
	}
	path := strings.TrimPrefix(r.URL.Path, "/api/share-links/")
	if path == "setup" && r.Method == "GET" {
		w.Header().Set("Content-Type", "application/zip")
		w.Header().Set("Content-Disposition", `attachment; filename="Midir-Report-Sharing.zip"`)
		_, _ = w.Write(setupArchive)
		return
	}
	if path == "worker-code" && r.Method == "GET" {
		z, e := zip.NewReader(bytes.NewReader(setupArchive), int64(len(setupArchive)))
		if e == nil {
			for _, f := range z.File {
				if f.Name != "worker.mjs" {
					continue
				}
				r, err := f.Open()
				if err != nil {
					break
				}
				b, err := io.ReadAll(r)
				_ = r.Close()
				if err != nil {
					break
				}
				w.Header().Set("Content-Type", "text/plain; charset=utf-8")
				_, _ = w.Write(b)
				return
			}
		}
		fail(w, 500, "Unable to load Worker code.")
		return
	}

	c, e := s.load()
	if e != nil {
		fail(w, 500, "Unable to read Share Links configuration.")
		return
	}
	if path == "config" && r.Method != "GET" && !host {
		fail(w, 403, "This action requires the capture computer.")
		return
	}
	if path == "config" && r.Method == "GET" {
		reply(w, 200, map[string]any{"configured": c.URL != "" && c.Key != "", "url": c.URL, "lan": c.LAN, "canManage": host})
		return
	}
	if path == "config" && r.Method == "POST" && host {
		var input config
		if json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096)).Decode(&input) != nil {
			fail(w, 400, "Invalid configuration.")
			return
		}
		input.URL = strings.TrimRight(strings.TrimSpace(input.URL), "/")
		if input.Key == "" && input.URL == c.URL {
			input.Key = c.Key
		}
		if !serviceURL.MatchString(input.URL) || !uploadKey.MatchString(input.Key) {
			fail(w, 400, "Enter the HTTPS workers.dev service URL and private upload key.")
			return
		}
		if s.save(input) != nil {
			fail(w, 500, "Unable to save configuration.")
			return
		}
		reply(w, 200, map[string]bool{"saved": true})
		return
	}
	if path == "config" && r.Method == "DELETE" && host {
		if s.save(config{}) != nil {
			fail(w, 500, "Unable to disconnect.")
			return
		}
		reply(w, 200, map[string]bool{"saved": true})
		return
	}
	if !serviceURL.MatchString(c.URL) || !uploadKey.MatchString(c.Key) {
		fail(w, 409, "Configure Share Links in Settings first.")
		return
	}
	var endpoint string
	var body io.Reader
	switch {
	case path == "test" && r.Method == "GET" && (host || c.LAN):
		endpoint = "/api/status"
	case path == "reports" && r.Method == "GET" && host:
		endpoint = "/api/reports"
	case path == "reports" && r.Method == "DELETE" && host && shareID.MatchString(r.URL.Query().Get("id")):
		endpoint = "/api/reports/" + r.URL.Query().Get("id")
	case path == "reports" && r.Method == "POST" && (host || c.LAN):
		if r.ContentLength <= 0 || r.ContentLength > maxBytes {
			fail(w, 413, "Report exceeds the 48 MiB share limit.")
			return
		}
		endpoint = "/api/reports"
		body = http.MaxBytesReader(w, r.Body, maxBytes)
	default:
		fail(w, 403, "This action requires the capture computer (or enabled LAN upload).")
		return
	}
	select {
	case s.busy <- struct{}{}:
		defer func() { <-s.busy }()
	default:
		fail(w, 429, "Another share request is running.")
		return
	}
	req, e := http.NewRequestWithContext(r.Context(), r.Method, c.URL+endpoint, body)
	if e != nil {
		fail(w, 400, "Invalid share request.")
		return
	}
	req.Header.Set("Authorization", "Bearer "+c.Key)
	if body != nil {
		req.ContentLength = r.ContentLength
		contentType := r.Header.Get("Content-Type")
		if contentType == "" {
			contentType = "text/html; charset=utf-8"
		}
		if contentType != "application/zip" && contentType != "text/html; charset=utf-8" {
			fail(w, 415, "Expected HTML report or session ZIP.")
			return
		}
		req.Header.Set("Content-Type", contentType)
		for _, k := range []string{"X-Report-Days", "X-Report-Title", "X-Report-Description", "X-Report-Filename"} {
			v := r.Header.Get(k)
			if len(v) > 6000 {
				fail(w, 400, "Report preview too long.")
				return
			}
			req.Header.Set(k, v)
		}
	}
	res, e := s.client.Do(req)
	if e != nil {
		fail(w, 502, "Share service connection failed. Check your service before retrying.")
		return
	}
	defer res.Body.Close()
	// Never forward arbitrary HTML or redirects from the remote service.
	if res.StatusCode >= 300 && res.StatusCode < 400 {
		fail(w, 502, "Share service returned an unexpected redirect.")
		return
	}
	raw, e := io.ReadAll(io.LimitReader(res.Body, 1<<20))
	if e != nil || !json.Valid(raw) {
		fail(w, 502, "Invalid response from share service.")
		return
	}
	if res.StatusCode >= 200 && res.StatusCode < 300 && path == "reports" {
		if r.Method == "POST" {
			if name, err := url.PathUnescape(r.Header.Get("X-Report-Filename")); err == nil {
				s.recordHistory(c, raw, cleanHistoryFilename(name))
			}
		} else if r.Method == "GET" {
			raw = s.decorateHistory(c, raw)
		}
	}
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(res.StatusCode)
	_, _ = w.Write(raw)
}
