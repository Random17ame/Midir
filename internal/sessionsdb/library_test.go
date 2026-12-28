package sessionsdb

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

type memoryStore struct {
	entries     map[string]Entry
	writes      int
	fail        error
	beforeApply func()
}

func newMemoryStore() *memoryStore { return &memoryStore{entries: map[string]Entry{}} }
func (m *memoryStore) Catalog(context.Context) (map[string]Entry, error) {
	out := map[string]Entry{}
	for id, v := range m.entries {
		out[id] = v
	}
	return out, nil
}
func (m *memoryStore) Apply(_ context.Context, changed []Entry, deleted []string) error {
	if m.beforeApply != nil {
		m.beforeApply()
	}
	if m.fail != nil {
		return m.fail
	}
	for _, id := range deleted {
		delete(m.entries, id)
	}
	for _, e := range changed {
		m.entries[e.ID] = e
	}
	m.writes += len(changed) + len(deleted)
	return nil
}
func (m *memoryStore) Close() error { return nil }
func allowed() bool                 { return true }
func fixtureHeader(name string, start int64) string {
	return fmt.Sprintf(`{"EventId":9999,"summary":{"recordingId":"recording-0123456789abcdef0123456789abcdef","healingIncomplete":true,"name":%q,"startTime":%d,"duration":42.5,"totalDamage":1234,"totalHealing":75,"players":[{"id":"42","name":"Player A","arcanaName":"Harmonic Saint","arcanaIcon":"stale","dps":12.5,"totalDamage":1234,"totalHealing":75,"skillUses":[{"large":%q}],"healingByTarget":{"1":{"totalDamage":75}}}],"enemies":[{"name":"Enemy","raceId":7602,"totalDamage":1234}]}}`+"\n"+`{"EventId":3}`+"\n", name, start, strings.Repeat("x", 128*1024))
}
func writeFixture(t *testing.T, dir, id, raw string) {
	t.Helper()
	if err := os.WriteFile(filepath.Join(dir, id), []byte(raw), 0600); err != nil {
		t.Fatal(err)
	}
}
func TestCompactHeader(t *testing.T) {
	dir := t.TempDir()
	const id = "session-a.ndjson"
	writeFixture(t, dir, id, fixtureHeader("Fixture", 1790000000))
	sig, err := Stat(dir, id)
	if err != nil {
		t.Fatal(err)
	}
	e, err := Read(context.Background(), dir, id, sig)
	if err != nil {
		t.Fatal(err)
	}
	h := e.Metadata.Summary
	if h == nil || h.Name != "Fixture" || h.StartTime != 1790000000 || h.Duration != 42.5 || h.TotalHealing != 75 || !h.HealingIncomplete || h.RecordingID == "" || len(h.Players) != 1 || h.Players[0].TotalHealing != 75 || h.Players[0].ArcanaName != "Harmonic Saint" || len(h.Enemies) != 1 || h.Enemies[0].RaceID != 7602 {
		t.Fatalf("missing compact fields: %+v", h)
	}
	b, err := json.Marshal(e.Metadata)
	if err != nil {
		t.Fatal(err)
	}
	if len(b) > 1500 || strings.Contains(string(b), "skillUses") || strings.Contains(string(b), "healingByTarget") || strings.Contains(string(b), "arcanaIcon") {
		t.Fatal("heavy or presentation metadata retained")
	}
	if _, err = Read(context.Background(), dir, id, Signature{}); !errors.Is(err, ErrChanged) {
		t.Fatal(err)
	}
}
func TestReconcileLifecycle(t *testing.T) {
	ctx := context.Background()
	dir := t.TempDir()
	store := newMemoryStore()
	lib := newLibrary(dir, store)
	writeFixture(t, dir, "session-a.ndjson", fixtureHeader("A", 1790000000))
	writeFixture(t, dir, "session-b.ndjson", fixtureHeader("B", 1790000001))
	writeFixture(t, dir, "2026-01-01_01-02-03_Legacy.ndjson", "{\"EventId\":3}\n")
	writeFixture(t, dir, "session-hidden.ndjson", "{}\n")
	writeFixture(t, dir, "live-session.ndjson", fixtureHeader("Live", 1790000002))
	writeFixture(t, dir, ".midir-saving-x.tmp", fixtureHeader("Temp", 1790000003))
	rows, stats, err := lib.Reconcile(ctx, allowed)
	if err != nil || len(rows) != 3 || rows[0].ID != "session-b.ndjson" || rows[2].Metadata.Summary != nil || stats.Decoded != 4 || stats.Hidden != 1 {
		t.Fatal(rows, stats, err)
	}
	rows, stats, err = lib.Reconcile(ctx, allowed)
	if err != nil || len(rows) != 3 || stats.Reused != 4 || stats.Decoded != 0 || store.writes != 4 {
		t.Fatal(stats, err)
	}
	// External file update and deletion; a new save can reuse its projection.
	writeFixture(t, dir, "session-a.ndjson", fixtureHeader("A renamed", 1790000000))
	if err = os.Remove(filepath.Join(dir, "session-b.ndjson")); err != nil {
		t.Fatal(err)
	}
	id := "session-new.ndjson"
	writeFixture(t, dir, id, fixtureHeader("Published", 1790000005))
	sig, _ := Stat(dir, id)
	hint, err := Read(ctx, dir, id, sig)
	if err != nil {
		t.Fatal(err)
	}
	lib.Notify(id, &hint)
	rows, stats, err = lib.Reconcile(ctx, allowed)
	if err != nil || stats.Published != 1 || stats.Decoded != 1 || stats.Deleted != 1 || len(rows) != 3 || rows[0].ID != id || rows[1].Metadata.Name != "A renamed" {
		t.Fatal(rows, stats, err)
	}
	// Internal invalidation detects even a same-size, same-mtime edit.
	a := filepath.Join(dir, "session-a.ndjson")
	info, _ := os.Stat(a)
	writeFixture(t, dir, "session-a.ndjson", fixtureHeader("Z renamed", 1790000000))
	if err = os.Chtimes(a, info.ModTime(), info.ModTime()); err != nil {
		t.Fatal(err)
	}
	lib.Notify("session-a.ndjson", nil)
	rows, stats, err = lib.Reconcile(ctx, allowed)
	if err != nil || stats.Decoded != 1 || rows[1].Metadata.Name != "Z renamed" {
		t.Fatal(stats, err)
	}
	// A changed file must not use an old save hint.
	lib.Notify(id, &hint)
	writeFixture(t, dir, id, fixtureHeader("New header", 1790000005))
	rows, stats, err = lib.Reconcile(ctx, allowed)
	if err != nil || stats.Published != 0 || stats.Decoded != 1 || rows[0].Metadata.Name != "New header" {
		t.Fatal(stats, err)
	}
}
func TestReconcileInterruptedPreservesLastCatalog(t *testing.T) {
	ctx := context.Background()
	dir := t.TempDir()
	store := newMemoryStore()
	lib := newLibrary(dir, store)
	id := "session-a.ndjson"
	writeFixture(t, dir, id, fixtureHeader("Original", 1790000000))
	if _, _, err := lib.Reconcile(ctx, allowed); err != nil {
		t.Fatal(err)
	}
	writeFixture(t, dir, id, fixtureHeader("Changed name", 1790000000))
	lib.Notify(id, nil)
	count := 0
	_, _, err := lib.Reconcile(ctx, func() bool { count++; return count < 3 })
	if !errors.Is(err, ErrPublicationInterrupted) || store.entries[id].Metadata.Name != "Original" {
		t.Fatal(err)
	}
	store.fail = errors.New("write failed")
	if _, _, err = lib.Reconcile(ctx, allowed); err == nil || store.entries[id].Metadata.Name != "Original" {
		t.Fatal(err)
	}
	store.fail = nil
	oldRead := lib.read
	lib.read = func(ctx context.Context, dir, id string, s Signature) (Entry, error) {
		return Entry{}, errors.New("unreadable")
	}
	if _, _, err = lib.Reconcile(ctx, allowed); err == nil || store.entries[id].Metadata.Name != "Original" {
		t.Fatal(err)
	}
	lib.read = oldRead
	// New notification during decode aborts rather than claiming freshness.
	lib.read = func(ctx context.Context, dir, id string, s Signature) (Entry, error) {
		lib.Notify(id, nil)
		return oldRead(ctx, dir, id, s)
	}
	if _, _, err = lib.Reconcile(ctx, allowed); !errors.Is(err, ErrChanged) {
		t.Fatal(err)
	}
	lib.read = oldRead
	// Notification racing commit remains pending and is decoded again.
	store.beforeApply = func() { lib.Notify(id, nil) }
	if _, _, err = lib.Reconcile(ctx, allowed); !errors.Is(err, ErrChanged) {
		t.Fatal(err)
	}
	store.beforeApply = nil
	rows, stats, err := lib.Reconcile(ctx, allowed)
	if err != nil || len(rows) != 1 || stats.Decoded != 1 || rows[0].Metadata.Name != "Changed name" {
		t.Fatal(stats, err)
	}
	lib.directory = filepath.Join(dir, "missing")
	if _, _, err = lib.Reconcile(ctx, allowed); err == nil || len(store.entries) != 1 {
		t.Fatal(err)
	}
}
func TestNotifyDoesNotWaitForReconciliation(t *testing.T) {
	dir := t.TempDir()
	lib := newLibrary(dir, newMemoryStore())
	lib.mu.Lock()
	defer lib.mu.Unlock()
	done := make(chan struct{})
	go func() { lib.Notify("session-a.ndjson", nil); close(done) }()
	select {
	case <-done:
	case <-time.After(2 * time.Second):
		t.Fatal("mutation blocked behind scan")
	}
}
func TestReconcileFileChangedDuringRead(t *testing.T) {
	ctx := context.Background()
	dir := t.TempDir()
	store := newMemoryStore()
	lib := newLibrary(dir, store)
	id := "session-a.ndjson"
	writeFixture(t, dir, id, fixtureHeader("Original", 1790000000))
	lib.read = func(ctx context.Context, dir, id string, s Signature) (Entry, error) {
		e, err := Read(ctx, dir, id, s)
		writeFixture(t, dir, id, fixtureHeader("External replacement", 1790000000))
		return e, err
	}
	if _, _, err := lib.Reconcile(ctx, allowed); !errors.Is(err, ErrChanged) || len(store.entries) != 0 {
		t.Fatal(err)
	}
}

func TestCurrentDuringCombat(t *testing.T) {
	ctx := context.Background()
	dir := t.TempDir()
	store := newMemoryStore()
	lib := newLibrary(dir, store)
	writeFixture(t, dir, "session-a.ndjson", fixtureHeader("First", 1790000000))
	if _, _, err := lib.Reconcile(ctx, allowed); err != nil {
		t.Fatal(err)
	}
	blocked := func() bool { return false }
	rows, stats, err := lib.Current(ctx, blocked)
	if err != nil || len(rows) != 1 || stats.Reused != 1 || store.writes != 1 {
		t.Fatal(rows, stats, err)
	}
	writeFixture(t, dir, "session-b.ndjson", fixtureHeader("Second", 1790000001))
	if _, _, err = lib.Current(ctx, blocked); !errors.Is(err, ErrPublicationInterrupted) {
		t.Fatal(err)
	}
	sig, err := Stat(dir, "session-b.ndjson")
	if err != nil {
		t.Fatal(err)
	}
	hint, err := Read(ctx, dir, "session-b.ndjson", sig)
	if err != nil {
		t.Fatal(err)
	}
	lib.Notify(hint.ID, &hint)
	rows, stats, err = lib.Current(ctx, blocked)
	if err != nil || len(rows) != 2 || stats.Published != 1 || store.writes != 1 {
		t.Fatal(rows, stats, err)
	}
	rows, stats, err = lib.Reconcile(ctx, allowed)
	if err != nil || len(rows) != 2 || stats.Published != 1 || store.writes != 2 {
		t.Fatal(rows, stats, err)
	}
	if err = os.Remove(filepath.Join(dir, "session-b.ndjson")); err != nil {
		t.Fatal(err)
	}
	lib.Notify("session-b.ndjson", nil)
	rows, stats, err = lib.Current(ctx, blocked)
	if err != nil || len(rows) != 1 || stats.Deleted != 1 || store.writes != 2 {
		t.Fatal(rows, stats, err)
	}
}
