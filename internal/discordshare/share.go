// Package discordshare exposes a local-network, explicit export delivery API.
package discordshare

import (
	"archive/zip"
	"bytes"
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"mime/multipart"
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

const maxZip = 100 << 20 // local resource ceiling, not a Discord entitlement
var webhookPath = regexp.MustCompile(`^/api(?:/v[0-9]+)?/webhooks/[0-9]{15,25}/[A-Za-z0-9_-]{30,200}$`)
var idPattern = regexp.MustCompile(`^[a-f0-9]{32}$`)

type destination struct {
	ID   string `json:"id"`
	Name string `json:"name"`
	URL  string `json:"url"`
}
type publicDestination struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}
type service struct {
	path   string
	port   string
	mu     sync.Mutex
	busy   chan struct{}
	client *http.Client
}

// Wrap before any reverse-proxy/RealIP middleware: trust the actual TCP peer only.
func Wrap(next http.Handler, path string, port int) http.Handler {
	tr := http.DefaultTransport.(*http.Transport).Clone()
	tr.Proxy = nil
	s := &service{path: path, port: fmt.Sprint(port), busy: make(chan struct{}, 1), client: &http.Client{Transport: tr, Timeout: 2 * time.Minute, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/api/discord" || strings.HasPrefix(r.URL.Path, "/api/discord/") {
			s.serve(w, r)
			return
		}
		next.ServeHTTP(w, r)
	})
}
func localIP(ip net.IP) bool {
	return ip != nil && (ip.IsLoopback() || ip.IsPrivate() || ip.IsLinkLocalUnicast())
}
func (s *service) authorized(r *http.Request) bool {
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil || !localIP(net.ParseIP(host)) {
		return false
	}
	h, p, err := net.SplitHostPort(r.Host)
	if err != nil || p != s.port || (h != "localhost" && !localIP(net.ParseIP(h))) {
		return false
	}
	if r.Header.Get("X-Midir-Discord") != "1" {
		return false
	}
	if origin := r.Header.Get("Origin"); origin != "" && origin != "http://"+r.Host {
		return false
	}
	if site := r.Header.Get("Sec-Fetch-Site"); site != "" && site != "same-origin" && site != "none" {
		return false
	}
	// LAN browsers may list public destination labels and explicitly send to
	// configured destinations. Credential administration remains loopback-only.
	if r.URL.Path == "/api/discord/destinations" && r.Method == http.MethodGet || r.URL.Path == "/api/discord/send" && r.Method == http.MethodPost {
		return true
	}
	return net.ParseIP(host).IsLoopback() && (h == "localhost" || net.ParseIP(h) != nil && net.ParseIP(h).IsLoopback())
}
func validURL(raw string) (string, bool) {
	u, err := url.Parse(strings.TrimSpace(raw))
	if err != nil || u.Scheme != "https" || u.Host != "discord.com" || u.User != nil || u.RawQuery != "" || u.ForceQuery || u.Fragment != "" || u.RawPath != "" || !webhookPath.MatchString(u.Path) {
		return "", false
	}
	return u.String(), true
}
func (s *service) load() ([]destination, error) {
	b, err := os.ReadFile(s.path)
	if os.IsNotExist(err) {
		return []destination{}, nil
	}
	if err != nil {
		return nil, err
	}
	var ds []destination
	if err = json.Unmarshal(b, &ds); err != nil {
		return nil, err
	}
	if ds == nil {
		ds = []destination{}
	}
	return ds, nil
}
func (s *service) save(ds []destination) error {
	b, err := json.MarshalIndent(ds, "", "  ")
	if err != nil {
		return err
	}
	f, err := os.CreateTemp(filepath.Dir(s.path), ".discord-webhooks-*")
	if err != nil {
		return err
	}
	defer os.Remove(f.Name())
	if _, err = f.Write(b); err != nil {
		f.Close()
		return err
	}
	if err = f.Close(); err != nil {
		return err
	}
	return os.Rename(f.Name(), s.path)
}
func reply(w http.ResponseWriter, code int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(code)
	_ = json.NewEncoder(w).Encode(v)
}
func fail(w http.ResponseWriter, code int, message string) {
	reply(w, code, map[string]string{"error": message})
}
func (s *service) serve(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	if !s.authorized(r) {
		fail(w, 403, "Discord sharing requires a local-network Midir browser; webhook setup and tests require localhost.")
		return
	}
	path := strings.TrimPrefix(r.URL.Path, "/api/discord/")
	if path == "destinations" && (r.Method == http.MethodGet || r.Method == http.MethodPost || r.Method == http.MethodDelete) {
		s.mu.Lock()
		defer s.mu.Unlock()
		ds, err := s.load()
		if err != nil {
			fail(w, 500, "Unable to read saved Discord destinations.")
			return
		}
		if r.Method == http.MethodPost {
			var d struct {
				Name string
				URL  string
			}
			if json.NewDecoder(http.MaxBytesReader(w, r.Body, 8192)).Decode(&d) != nil {
				fail(w, 400, "Invalid destination.")
				return
			}
			d.Name = strings.TrimSpace(d.Name)
			u, ok := validURL(d.URL)
			if !ok || d.Name == "" || len([]rune(d.Name)) > 80 {
				fail(w, 400, "Enter a destination name and an HTTPS discord.com webhook URL.")
				return
			}
			if len(ds) >= 30 {
				fail(w, 400, "Maximum 30 destinations.")
				return
			}
			var token [16]byte
			if _, err := rand.Read(token[:]); err != nil {
				fail(w, 500, "Unable to create destination.")
				return
			}
			ds = append(ds, destination{hex.EncodeToString(token[:]), d.Name, u})
			if s.save(ds) != nil {
				fail(w, 500, "Unable to save destinations.")
				return
			}
		} else if r.Method == http.MethodDelete {
			id := r.URL.Query().Get("id")
			if !idPattern.MatchString(id) {
				fail(w, 400, "Invalid destination.")
				return
			}
			filtered := ds[:0]
			for _, d := range ds {
				if d.ID != id {
					filtered = append(filtered, d)
				}
			}
			ds = filtered
			if s.save(ds) != nil {
				fail(w, 500, "Unable to save destinations.")
				return
			}
		}
		out := make([]publicDestination, 0, len(ds))
		for _, d := range ds {
			out = append(out, publicDestination{d.ID, d.Name})
		}
		reply(w, 200, out)
		return
	}
	if r.Method != http.MethodPost || (path != "test" && path != "send") {
		fail(w, 404, "Unknown Discord action.")
		return
	}
	select {
	case s.busy <- struct{}{}:
		defer func() { <-s.busy }()
	default:
		fail(w, 409, "Another Discord request is in progress.")
		return
	}
	id := r.URL.Query().Get("id")
	s.mu.Lock()
	ds, err := s.load()
	s.mu.Unlock()
	if err != nil {
		fail(w, 500, "Unable to read destinations.")
		return
	}
	var raw string
	for _, d := range ds {
		if d.ID == id {
			raw = d.URL
			break
		}
	}
	target, ok := validURL(raw)
	if !ok {
		fail(w, 404, "Destination not found or invalid.")
		return
	}
	var name, title, description, message string
	var file []byte
	if path == "test" {
		message = "Midir webhook test — connection successful."
	} else {
		r.Body = http.MaxBytesReader(w, r.Body, maxZip+(64<<10))
		mr, e := r.MultipartReader()
		if e != nil {
			fail(w, 400, "Expected a ZIP attachment.")
			return
		}
		for {
			p, e := mr.NextPart()
			if e == io.EOF {
				break
			}
			if e != nil {
				fail(w, 400, "Invalid or oversized upload.")
				return
			}
			field := p.FormName()
			limit := int64(8192)
			if field == "file" {
				limit = maxZip
			}
			b, e := io.ReadAll(io.LimitReader(p, limit+1))
			p.Close()
			if e != nil || int64(len(b)) > limit {
				fail(w, 413, "Attachment exceeds the local upload limit. Save the ZIP locally.")
				return
			}
			switch field {
			case "file":
				if file != nil {
					fail(w, 400, "Only one ZIP is allowed per message.")
					return
				}
				file = b
				name = p.FileName()
			case "title":
				title = string(b)
			case "description":
				description = string(b)
			case "message":
				message = string(b)
			default:
				fail(w, 400, "Invalid upload field.")
				return
			}
		}
		if len(file) == 0 || !strings.HasSuffix(strings.ToLower(name), ".zip") || strings.ContainsAny(name, "/\\\r\n\x00") || len(name) > 250 {
			fail(w, 400, "A valid ZIP filename is required.")
			return
		}
		if _, e := zip.NewReader(bytes.NewReader(file), int64(len(file))); e != nil {
			fail(w, 400, "Invalid ZIP attachment.")
			return
		}
		if len([]rune(title)) > 256 || len([]rune(description)) > 4096 || len([]rune(message)) > 2000 {
			fail(w, 400, "Discord message is too long.")
			return
		}
	}
	status := s.deliver(r.Context(), target, name, file, title, description, message)
	if status != "" {
		fail(w, 502, status)
		return
	}
	reply(w, 200, map[string]bool{"sent": true})
}
func (s *service) deliver(ctx context.Context, target, name string, file []byte, title, description, message string) string {
	payload := map[string]any{"username": "Midir", "allowed_mentions": map[string]any{"parse": []string{}}, "content": message}
	if title != "" || description != "" {
		payload["embeds"] = []any{map[string]any{"title": title, "description": description, "color": 0x5865f2}}
	}
	var body bytes.Buffer
	var contentType string
	if file != nil {
		payload["attachments"] = []any{map[string]any{"id": 0, "filename": name}}
		m := multipart.NewWriter(&body)
		j, _ := json.Marshal(payload)
		if m.WriteField("payload_json", string(j)) != nil {
			return "Unable to prepare upload."
		}
		part, e := m.CreateFormFile("files[0]", name)
		if e != nil {
			return "Unable to prepare upload."
		}
		if _, e = part.Write(file); e != nil {
			return "Unable to prepare upload."
		}
		if m.Close() != nil {
			return "Unable to prepare upload."
		}
		contentType = m.FormDataContentType()
	} else {
		_ = json.NewEncoder(&body).Encode(payload)
		contentType = "application/json"
	}
	req, e := http.NewRequestWithContext(ctx, http.MethodPost, target+"?wait=true", &body)
	if e != nil {
		return "Unable to prepare Discord request."
	}
	req.Header.Set("Content-Type", contentType)
	req.Header.Set("User-Agent", "Midir Discord Export")
	res, e := s.client.Do(req)
	if e != nil {
		return "Discord connection failed or timed out. Check the channel before retrying; delivery may be uncertain."
	}
	defer res.Body.Close()
	_, _ = io.Copy(io.Discard, io.LimitReader(res.Body, 8192))
	if res.StatusCode >= 200 && res.StatusCode < 300 {
		return ""
	}
	switch res.StatusCode {
	case 401, 403, 404:
		return "Discord rejected the webhook. Check its permissions or replace the URL."
	case 413:
		return "Discord rejected the attachment size. Download the ZIP locally or export fewer sessions."
	case 429:
		return "Discord rate limit reached. Wait before retrying."
	default:
		return fmt.Sprintf("Discord rejected the request (HTTP %d). Check the attachment size and channel.", res.StatusCode)
	}
}
