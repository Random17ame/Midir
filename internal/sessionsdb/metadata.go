// Package sessionsdb maintains a disposable, compact catalog of saved recordings.
// It does not write to the recordings and never needs the live capture lock.
package sessionsdb

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"time"
)

const Filename = "sessions.db"
const SchemaVersion = 1
const applicationID = 0x4d534442   // MSDB, different from both existing databases.
const maxHeader = 32 * 1024 * 1024 // Existing Midir session header limit.

var ErrChanged = errors.New("saved session inventory changed; retry catalog refresh")
var ErrPublicationInterrupted = errors.New("session catalog refresh interrupted")
var ErrIncompatible = errors.New("incompatible session catalog; do not modify automatically")
var ErrCloseFailed = errors.New("session catalog connection could not be safely closed")

type Player struct {
	ID           string  `json:"id,omitempty"`
	Name         string  `json:"name"`
	DPS          float32 `json:"dps"`
	ArcanaName   string  `json:"arcanaName"`
	TotalDamage  float32 `json:"totalDamage"`
	TotalHealing float32 `json:"totalHealing"`
}
type Enemy struct {
	Name        string  `json:"name"`
	RaceID      uint32  `json:"raceId"`
	TotalDamage float32 `json:"totalDamage"`
}
type Summary struct {
	RecordingID       string   `json:"recordingId,omitempty"`
	HealingIncomplete bool     `json:"healingIncomplete,omitempty"`
	Name              string   `json:"name"`
	StartTime         int64    `json:"startTime"`
	Duration          float64  `json:"duration"`
	TotalDamage       float32  `json:"totalDamage"`
	TotalHealing      float32  `json:"totalHealing"`
	Players           []Player `json:"players"`
	Enemies           []Enemy  `json:"enemies"`
}

// Missing/legacy headers are represented by a nil Summary. Invalid-date files
// remain in the catalog with StartTime zero (not displayed), so warm scans do
// not repeatedly decode the same unlistable file. No recording ID is invented.
type Metadata struct {
	Name      string   `json:"name"`
	StartTime int64    `json:"startTime"`
	Summary   *Summary `json:"summary,omitempty"`
}
type Signature struct{ Size, ModifiedNs int64 }
type Entry struct {
	ID        string
	Signature Signature
	Metadata  Metadata
}

func validID(id string) bool {
	return strings.HasSuffix(id, ".ndjson") && !strings.EqualFold(id, "live-session.ndjson") && filepath.Base(id) == id && !strings.ContainsAny(id, "/\\:\x00")
}
func signature(info os.FileInfo) Signature { return Signature{info.Size(), info.ModTime().UnixNano()} }
func Stat(directory, id string) (Signature, error) {
	if !validID(id) {
		return Signature{}, errors.New("invalid saved filename")
	}
	info, err := os.Lstat(filepath.Join(directory, id))
	if err != nil {
		return Signature{}, err
	}
	if !info.Mode().IsRegular() {
		return Signature{}, errors.New("not a regular saved recording")
	}
	return signature(info), nil
}
func Inventory(ctx context.Context, directory string) (map[string]Signature, error) {
	files, err := os.ReadDir(directory)
	if err != nil {
		return nil, err
	}
	result := make(map[string]Signature)
	for _, f := range files {
		if err := ctx.Err(); err != nil {
			return nil, err
		}
		if f.IsDir() || !validID(f.Name()) {
			continue
		}
		sig, err := Stat(directory, f.Name())
		if err != nil {
			return nil, err
		}
		result[f.Name()] = sig
	}
	return result, nil
}

// Decode directly into the compact structure: encoding/json skips heavy skill,
// healing and other arrays instead of allocating them as interface{} trees.
func Read(ctx context.Context, directory, id string, expected Signature) (Entry, error) {
	e := Entry{ID: id, Signature: expected}
	if !validID(id) {
		return e, errors.New("invalid saved filename")
	}
	if err := ctx.Err(); err != nil {
		return e, err
	}
	path := filepath.Join(directory, id)
	before, err := os.Lstat(path)
	if err != nil {
		return e, err
	}
	if !before.Mode().IsRegular() || signature(before) != expected {
		return e, ErrChanged
	}
	f, err := os.Open(path)
	if err != nil {
		return e, err
	}
	defer f.Close()
	opened, err := f.Stat()
	if err != nil {
		return e, err
	}
	if !os.SameFile(before, opened) || signature(opened) != expected {
		return e, ErrChanged
	}
	scanner := bufio.NewScanner(f)
	scanner.Buffer(make([]byte, 64*1024), maxHeader)
	var h struct {
		EventID int      `json:"eventId"`
		Summary *Summary `json:"summary"`
	}
	if scanner.Scan() && json.Unmarshal(scanner.Bytes(), &h) == nil && h.EventID == 9999 && h.Summary != nil {
		if h.Summary.StartTime > 0 {
			e.Metadata = Metadata{Name: h.Summary.Name, StartTime: h.Summary.StartTime, Summary: h.Summary}
		}
	} else {
		// Same legacy filename interpretation as the current session list.
		parts := strings.SplitN(id, "_", 3)
		if len(parts) >= 3 {
			if start, err := time.Parse("2006-01-02 15:04:05", parts[0]+" "+strings.ReplaceAll(parts[1], "-", ":")); err == nil && start.Unix() > 0 {
				e.Metadata = Metadata{Name: strings.TrimSuffix(parts[2], ".ndjson"), StartTime: start.Unix()}
			}
		}
	}
	if err := scanner.Err(); err != nil {
		return e, fmt.Errorf("read saved header %s: %w", id, err)
	}
	after, err := os.Lstat(path)
	if err != nil {
		return e, err
	}
	if !os.SameFile(before, after) || signature(after) != expected {
		return e, ErrChanged
	}
	if err := ctx.Err(); err != nil {
		return e, err
	}
	return e, nil
}
