// Package packetdiag records opt-in, bounded diagnostic evidence independently
// of the session logger. Its files are private, not portable damage reports.
package packetdiag

import (
	"bufio"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"sync"
	"sync/atomic"
	"time"
)

const Duration = 120 * time.Second
const MaxBytes int64 = 32 * 1024 * 1024
const footerReserve int64 = 64 * 1024

type Status struct {
	Active    bool              `json:"active"`
	File      string            `json:"file,omitempty"`
	StartedAt time.Time         `json:"startedAt"`
	EndsAt    time.Time         `json:"endsAt"`
	Bytes     int64             `json:"bytes"`
	Records   uint64            `json:"records"`
	Reason    string            `json:"reason,omitempty"`
	Error     string            `json:"error,omitempty"`
	Counts    map[string]uint64 `json:"counts"`
	Opcodes   map[string]uint64 `json:"opcodes"`
}

type Recorder struct {
	mu       sync.Mutex
	active   atomic.Bool
	dir      string
	duration time.Duration
	limit    int64
	timer    *time.Timer
	file     *os.File
	writer   *bufio.Writer
	path     string
	status   Status
}

func New(dir string) *Recorder {
	return &Recorder{dir: dir, duration: Duration, limit: MaxBytes}
}

var Live = New(filepath.Join("logs", "packet-diagnostics"))

func (r *Recorder) Enabled() bool { return r.active.Load() }

func (r *Recorder) Start(meta map[string]any) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.active.Load() {
		return errors.New("diagnostic capture already running")
	}
	if err := os.MkdirAll(r.dir, 0700); err != nil {
		return err
	}
	f, err := os.CreateTemp(r.dir, "packet-diagnostic-*.ndjson")
	if err != nil {
		return err
	}
	r.file, r.path = f, f.Name()
	r.writer = bufio.NewWriterSize(f, 64*1024)
	now := time.Now()
	r.status = Status{Active: true, File: filepath.Base(r.path), StartedAt: now, EndsAt: now.Add(r.duration), Counts: map[string]uint64{}, Opcodes: map[string]uint64{}}
	r.active.Store(true)
	r.writeLocked("start", map[string]any{"format": 1, "build": "64.f", "durationSeconds": r.duration.Seconds(), "maxBytes": r.limit, "capture": meta})
	if !r.active.Load() {
		return errors.New("could not write diagnostic header")
	}
	// A timer belonging to an older run must never stop a later run.
	path := r.path
	r.timer = time.AfterFunc(r.duration, func() {
		r.mu.Lock()
		defer r.mu.Unlock()
		if r.path == path {
			r.finishLocked("time limit")
		}
	})
	return nil
}

// Record builds the data only while active. The callback must not retain or
// mutate shared packet buffers; serialization completes before Record returns.
func (r *Recorder) Record(kind string, data func() map[string]any) {
	if !r.active.Load() {
		return
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	if !r.active.Load() {
		return
	}
	r.writeLocked(kind, data())
}

// Count tracks early receive/decoder stages without logging a line per frame.
func (r *Recorder) Count(kind string) {
	if !r.active.Load() {
		return
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.active.Load() {
		r.status.Counts[kind]++
	}
}

func (r *Recorder) Opcode(op uint32) {
	if !r.active.Load() {
		return
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	if !r.active.Load() {
		return
	}
	key := fmt.Sprintf("0x%X", op)
	if _, ok := r.status.Opcodes[key]; !ok && len(r.status.Opcodes) >= 512 {
		key = "other"
	}
	r.status.Opcodes[key]++
}

func (r *Recorder) writeLocked(kind string, data map[string]any) {
	row, err := json.Marshal(map[string]any{"kind": kind, "time": time.Now().UTC(), "data": data})
	if err != nil {
		r.status.Counts["serialization_errors"]++
		return
	}
	if r.status.Bytes+int64(len(row))+1 > r.limit-footerReserve {
		r.finishLocked("size limit")
		return
	}
	if _, err = r.writer.Write(append(row, '\n')); err != nil {
		r.status.Error = err.Error()
		r.finishLocked("write error")
		return
	}
	r.status.Bytes += int64(len(row)) + 1
	r.status.Records++
	r.status.Counts[kind]++
}

func (r *Recorder) Stop() { r.mu.Lock(); defer r.mu.Unlock(); r.finishLocked("stopped by user") }

func (r *Recorder) finishLocked(reason string) {
	if !r.active.Load() {
		return
	}
	r.active.Store(false)
	r.status.Active = false
	r.status.Reason = reason
	if r.timer != nil {
		r.timer.Stop()
		r.timer = nil
	}
	row, err := json.Marshal(map[string]any{"kind": "summary", "time": time.Now().UTC(), "data": r.status})
	if err == nil && r.status.Bytes+int64(len(row))+1 <= r.limit {
		if n, e := r.writer.Write(append(row, '\n')); e != nil {
			r.status.Error = e.Error()
		} else {
			r.status.Bytes += int64(n)
		}
	}
	if err := r.writer.Flush(); err != nil {
		r.status.Error = err.Error()
	}
	if err := r.file.Close(); err != nil {
		r.status.Error = err.Error()
	}
	r.file = nil
	r.writer = nil
}

func (r *Recorder) Status() Status {
	r.mu.Lock()
	defer r.mu.Unlock()
	s := r.status
	s.Counts = clone(r.status.Counts)
	s.Opcodes = clone(r.status.Opcodes)
	return s
}
func clone(m map[string]uint64) map[string]uint64 {
	v := make(map[string]uint64, len(m))
	for k, n := range m {
		v[k] = n
	}
	return v
}

// OpenLatest only serves the immutable, stopped capture. Earlier captures remain
// on disk, but the API never accepts an arbitrary path.
func (r *Recorder) OpenLatest() (*os.File, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.active.Load() || r.path == "" {
		return nil, errors.New("stop a diagnostic capture before downloading")
	}
	return os.Open(r.path)
}
