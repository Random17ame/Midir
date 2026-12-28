package leaderboardapi

import (
	"bufio"
	"bytes"
	"context"
	"encoding/hex"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"
)

// FileSessions reads only saved-file headers. No session bytes are written and
// no capture/session locks are held during directory scans. It fails closed on
// an unreadable or ambiguous saved file instead of silently declaring it deleted.
type FileSessions struct{ Directory string }

func (f FileSessions) path(id string) (string, error) {
	if !validID(id) {
		return "", errors.New("invalid saved filename")
	}
	return filepath.Join(f.Directory, id), nil
}
func (f FileSessions) Absent(ctx context.Context, id string) (bool, error) {
	if err := ctx.Err(); err != nil {
		return false, err
	}
	path, err := f.path(id)
	if err != nil {
		return false, err
	}
	// Missing directory is not proof that all indexed sessions were deleted.
	dir, err := os.Stat(f.Directory)
	if err != nil {
		return false, err
	}
	if !dir.IsDir() {
		return false, errors.New("saved directory unavailable")
	}
	_, err = os.Lstat(path)
	if os.IsNotExist(err) {
		return true, nil
	}
	return false, err
}
func validRecordingIdentity(s string) bool {
	n := 0
	raw := ""
	switch {
	case strings.HasPrefix(s, "recording-"):
		n = 32
		raw = strings.TrimPrefix(s, "recording-")
	case strings.HasPrefix(s, "legacy-sha256-"):
		n = 64
		raw = strings.TrimPrefix(s, "legacy-sha256-")
	}
	_, err := hex.DecodeString(raw)
	return n > 0 && len(raw) == n && raw == strings.ToLower(raw) && err == nil
}
func (f FileSessions) Lookup(ctx context.Context, id string) (Source, error) {
	if err := ctx.Err(); err != nil {
		return Source{}, err
	}
	path, err := f.path(id)
	if err != nil {
		return Source{}, err
	}
	before, err := os.Lstat(path)
	if err != nil {
		return Source{}, err
	}
	if !before.Mode().IsRegular() {
		return Source{}, errors.New("not a regular saved file")
	}
	file, err := os.Open(path)
	if err != nil {
		return Source{}, err
	}
	defer file.Close()
	opened, err := file.Stat()
	if err != nil {
		return Source{}, err
	}
	if !os.SameFile(before, opened) || !opened.Mode().IsRegular() {
		return Source{}, errors.New("recording changed while opening")
	}
	scanner := bufio.NewScanner(file)
	scanner.Buffer(make([]byte, 64*1024), 32*1024*1024)
	var h struct {
		EventId int `json:"eventId"`
		Summary *struct {
			Name        string `json:"name"`
			StartTime   int64  `json:"startTime"`
			RecordingID string `json:"recordingId"`
		} `json:"summary"`
	}
	source := Source{SessionID: id}
	if scanner.Scan() {
		if json.Unmarshal(scanner.Bytes(), &h) == nil && h.EventId == 9999 && h.Summary != nil {
			source.SessionName = h.Summary.Name
			source.RecordingStartMs = h.Summary.StartTime * 1000
			if h.Summary.StartTime <= 0 || h.Summary.StartTime > 9007199254740 {
				return Source{}, errors.New("invalid recording date")
			}
			if validRecordingIdentity(h.Summary.RecordingID) {
				v := h.Summary.RecordingID
				source.RecordingID = &v
			}
		}
	}
	if err = scanner.Err(); err != nil {
		return Source{}, err
	}
	if source.RecordingStartMs == 0 {
		parts := strings.SplitN(id, "_", 3)
		if len(parts) < 3 {
			return Source{}, errors.New("unrecognized saved recording header")
		}
		date, e := time.Parse("2006-01-02 15:04:05", parts[0]+" "+strings.ReplaceAll(parts[1], "-", ":"))
		if e != nil || date.Unix() <= 0 {
			return Source{}, errors.New("unrecognized legacy filename")
		}
		source.RecordingStartMs = date.UnixMilli()
		source.SessionName = strings.TrimSuffix(parts[2], ".ndjson")
	}
	after, err := os.Lstat(path)
	if err != nil {
		return Source{}, err
	}
	if !os.SameFile(opened, after) || opened.Size() != after.Size() || !opened.ModTime().Equal(after.ModTime()) {
		return Source{}, errors.New("recording changed while reading header")
	}
	// v7 Session.EndTime is omitted in the saved list; size/mtime omit zero.
	var size, modified any
	if after.Size() != 0 {
		size = after.Size()
	}
	if after.ModTime().UnixMilli() != 0 {
		modified = after.ModTime().UnixMilli()
	}
	var b bytes.Buffer
	enc := json.NewEncoder(&b)
	enc.SetEscapeHTML(false)
	if err = enc.Encode([]any{id, source.RecordingStartMs / 1000, nil, size, modified}); err != nil {
		return Source{}, err
	}
	source.Signature = strings.ReplaceAll(strings.ReplaceAll(strings.TrimSuffix(b.String(), "\n"), `\u2028`, "\u2028"), `\u2029`, "\u2029")
	return source, nil
}
func (f FileSessions) Inventory(ctx context.Context) ([]Source, error) {
	files, err := os.ReadDir(f.Directory)
	if err != nil {
		return nil, err
	}
	out := []Source{}
	for _, file := range files {
		if err = ctx.Err(); err != nil {
			return nil, err
		}
		if file.IsDir() || !strings.HasSuffix(file.Name(), ".ndjson") || strings.EqualFold(file.Name(), "live-session.ndjson") {
			continue
		}
		source, e := f.Lookup(ctx, file.Name())
		if e != nil {
			return nil, e
		}
		out = append(out, source)
	}
	// The existing saved-list sort is intentionally preserved for tie ordering.
	sort.Slice(out, func(i, j int) bool { return out[i].RecordingStartMs > out[j].RecordingStartMs })
	return out, nil
}
