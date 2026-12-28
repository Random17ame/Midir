package reportshare

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"time"
)

// The remote list is authoritative. Local metadata is only a display aid;
// no credential or report body is stored here.
type historyEntry struct {
	Service  string `json:"service"`
	ID       string `json:"id"`
	Filename string `json:"filename"`
	Expires  int64  `json:"expires"`
}

func (s *service) history() []historyEntry {
	b, err := os.ReadFile(s.path + ".history.json")
	if err != nil {
		return nil
	}
	var entries []historyEntry
	if json.Unmarshal(b, &entries) != nil {
		return nil
	}
	now := time.Now().UnixMilli()
	out := entries[:0]
	for _, e := range entries {
		if e.Expires > now && shareID.MatchString(e.ID) && serviceURL.MatchString(e.Service) {
			out = append(out, e)
		}
	}
	return out
}

// Called only while the service's existing request semaphore is held.
func (s *service) recordHistory(c config, raw []byte, filename string) {
	var r struct {
		ID      string `json:"id"`
		URL     string `json:"url"`
		Expires int64  `json:"expires"`
	}
	if json.Unmarshal(raw, &r) != nil || !shareID.MatchString(r.ID) || r.URL != c.URL+"/r/"+r.ID || r.Expires <= time.Now().UnixMilli() || filename == "" {
		return
	}
	entries := s.history()
	out := entries[:0]
	for _, e := range entries {
		if e.Service != c.URL || e.ID != r.ID {
			out = append(out, e)
		}
	}
	out = append(out, historyEntry{c.URL, r.ID, filename, r.Expires})
	if len(out) > 2000 {
		out = out[len(out)-2000:]
	}
	s.writeHistory(out)
}
func (s *service) writeHistory(entries []historyEntry) {
	b, err := json.Marshal(entries)
	if err != nil {
		return
	}
	f, err := os.CreateTemp(filepath.Dir(s.path), ".share-history-*")
	if err != nil {
		return
	}
	defer os.Remove(f.Name())
	_, err = f.Write(b)
	ce := f.Close()
	if err == nil && ce == nil {
		_ = os.Rename(f.Name(), s.path+".history.json")
	}
}
func (s *service) decorateHistory(c config, raw []byte) []byte {
	var rows []map[string]json.RawMessage
	if json.Unmarshal(raw, &rows) != nil || rows == nil {
		return raw
	}
	entries := s.history()
	names := map[string]string{}
	active := map[string]bool{}
	for _, e := range entries {
		if e.Service == c.URL {
			names[e.ID] = e.Filename
		}
	}
	for _, r := range rows {
		var id string
		_ = json.Unmarshal(r["id"], &id)
		if shareID.MatchString(id) {
			active[id] = true
		}
		if name := names[id]; name != "" {
			r["filename"], _ = json.Marshal(name)
		}
	}
	// Drop names of revoked links for this service once a valid remote list arrives.
	// A failed or malformed list must not discard history.
	valid := true
	for _, r := range rows {
		var id, u string
		var expiry int64
		if json.Unmarshal(r["id"], &id) != nil || !shareID.MatchString(id) || json.Unmarshal(r["url"], &u) != nil || u != c.URL+"/r/"+id || json.Unmarshal(r["expires"], &expiry) != nil || expiry <= 0 {
			valid = false
			break
		}
	}
	if valid && len(entries) > 0 {
		kept := entries[:0]
		for _, e := range entries {
			if e.Service != c.URL || active[e.ID] {
				kept = append(kept, e)
			}
		}
		if len(kept) != len(entries) {
			s.writeHistory(kept)
		}
	}
	b, err := json.Marshal(rows)
	if err != nil {
		return raw
	}
	return b
}
func cleanHistoryFilename(filename string) string {
	filename = strings.TrimSpace(filename)
	if len(filename) > 720 || (!strings.HasSuffix(strings.ToLower(filename), ".html") && !strings.HasSuffix(strings.ToLower(filename), ".zip")) {
		return ""
	}
	return filename
}
