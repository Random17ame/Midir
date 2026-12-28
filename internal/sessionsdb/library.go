package sessionsdb

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"sort"
	"sync"
)

// catalogStore is intentionally small so reconciliation can be verified without
// the bundled driver. Production uses Store and its SQL transactions.
type catalogStore interface {
	Catalog(context.Context) (map[string]Entry, error)
	Apply(context.Context, []Entry, []string) error
	Close() error
}

// An uncertain driver close must fail closed until the process exits.
var failedLeases struct {
	sync.Mutex
	items []*DirectoryLease
}

func retainLease(lease *DirectoryLease) {
	failedLeases.Lock()
	defer failedLeases.Unlock()
	failedLeases.items = append(failedLeases.items, lease)
}

type mutation struct {
	generation uint64
	hint       *Entry
}
type Stats struct{ Reused, Decoded, Published, Deleted, Hidden int }

// Library serializes scans, but notifications never wait for file I/O or SQL.
// No capture lock is acquired by Library. The caller supplies a cheap guard
// that is checked before expensive decoding, between files, and at publication.
type Library struct {
	mu         sync.Mutex
	pendingMu  sync.Mutex
	pending    map[string]mutation
	generation uint64
	directory  string
	store      catalogStore
	lease      *DirectoryLease
	read       func(context.Context, string, string, Signature) (Entry, error)
}

func newLibrary(directory string, s catalogStore) *Library {
	return &Library{directory: directory, store: s, pending: map[string]mutation{}, read: Read}
}
func OpenLibrary(ctx context.Context, dataDirectory, logsDirectory string) (*Library, error) {
	dataDirectory, err := CatalogDirectory(dataDirectory)
	if err != nil {
		return nil, err
	}
	logsDirectory, err = filepath.Abs(logsDirectory)
	if err != nil {
		return nil, err
	}
	logsDirectory, err = filepath.EvalSymlinks(logsDirectory)
	if err != nil {
		return nil, err
	}
	// Do not create or interpret a missing recording directory as an empty library.
	info, err := os.Stat(logsDirectory)
	if err != nil {
		return nil, err
	}
	if !info.IsDir() {
		return nil, errors.New("saved recording directory unavailable")
	}
	lease, err := AcquireDirectoryLease(dataDirectory)
	if err != nil {
		return nil, err
	}
	s, err := Open(ctx, dataDirectory)
	if err != nil {
		if !errors.Is(err, ErrCloseFailed) {
			_ = lease.Close()
		} else {
			retainLease(lease)
		}
		return nil, err
	}
	if err = s.bindDirectory(ctx, logsDirectory); err != nil {
		if s.Close() != nil {
			retainLease(lease)
			return nil, ErrCloseFailed
		}
		_ = lease.Close()
		return nil, err
	}
	l := newLibrary(logsDirectory, s)
	l.lease = lease
	return l, nil
}
func (l *Library) Close() error {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.store == nil {
		return nil
	}
	if err := l.store.Close(); err != nil {
		return err
	} // do not release ownership on uncertain close
	l.store = nil
	return l.lease.Close()
}

// Notify only records invalidation. A successful save can supply its already
// available compact metadata, with the signature from the published file.
// Rename/migrate/delete use nil to force re-read if the file still exists.
// No disk operations occur here. Caller must not mutate a supplied entry.
func (l *Library) Notify(id string, hint *Entry) {
	if !validID(id) {
		return
	}
	if hint != nil && (hint.ID != id || validate(*hint) != nil) {
		hint = nil
	}
	l.pendingMu.Lock()
	defer l.pendingMu.Unlock()
	l.generation++
	l.pending[id] = mutation{l.generation, hint}
}
func (l *Library) snapshot() (map[string]mutation, uint64) {
	l.pendingMu.Lock()
	defer l.pendingMu.Unlock()
	p := make(map[string]mutation, len(l.pending))
	for id, v := range l.pending {
		p[id] = v
	}
	return p, l.generation
}
func (l *Library) unchanged(g uint64) bool {
	l.pendingMu.Lock()
	defer l.pendingMu.Unlock()
	return l.generation == g
}
func (l *Library) acknowledge(p map[string]mutation) {
	l.pendingMu.Lock()
	defer l.pendingMu.Unlock()
	for id, v := range p {
		if l.pending[id].generation == v.generation {
			delete(l.pending, id)
		}
	}
}
func sameInventory(a, b map[string]Signature) bool {
	if len(a) != len(b) {
		return false
	}
	for id, v := range a {
		if w, ok := b[id]; !ok || w != v {
			return false
		}
	}
	return true
}
func checkAllowed(ctx context.Context, allowed func() bool) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	if allowed == nil || !allowed() {
		return ErrPublicationInterrupted
	}
	return nil
}
func visible(catalog map[string]Entry) []Entry {
	result := make([]Entry, 0, len(catalog))
	for _, e := range catalog {
		if e.Metadata.StartTime > 0 {
			result = append(result, e)
		}
	}
	sort.Slice(result, func(i, j int) bool {
		if result[i].Metadata.StartTime == result[j].Metadata.StartTime {
			return result[i].ID < result[j].ID
		}
		return result[i].Metadata.StartTime > result[j].Metadata.StartTime
	})
	return result
}

// Cached is a last-completed snapshot, not a freshness assertion. Stage 2 may
// use it while combat blocks reconciliation, with a visible stale-state hint.
func (l *Library) Cached(ctx context.Context) ([]Entry, error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.store == nil {
		return nil, errors.New("session catalog closed")
	}
	c, err := l.store.Catalog(ctx)
	if err != nil {
		return nil, err
	}
	return visible(c), nil
}

// Reconcile checks lightweight signatures before decoding. All changed/deleted
// entries are committed together only after inventory revalidation. A missing
// directory, unreadable file, or interrupted refresh is not a deletion signal.
func (l *Library) Reconcile(ctx context.Context, allowed func() bool) ([]Entry, Stats, error) {
	return l.reconcile(ctx, allowed, true)
}

// Current verifies the complete inventory and reuses catalog rows and save hints
// without publishing. A nil/false decode guard permits only lightweight work.
// Explicit fresh consumers may permit decoding even when publication is deferred.
func (l *Library) Current(ctx context.Context, decodeAllowed func() bool) ([]Entry, Stats, error) {
	return l.reconcile(ctx, decodeAllowed, false)
}

func (l *Library) reconcile(ctx context.Context, allowed func() bool, publish bool) ([]Entry, Stats, error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	var stats Stats
	if l.store == nil {
		return nil, stats, errors.New("session catalog closed")
	}
	if publish {
		if err := checkAllowed(ctx, allowed); err != nil {
			return nil, stats, err
		}
	}
	dirty, g := l.snapshot()
	inventory, err := Inventory(ctx, l.directory)
	if err != nil {
		return nil, stats, err
	}
	old, err := l.store.Catalog(ctx)
	if err != nil {
		return nil, stats, err
	}
	next := make(map[string]Entry, len(inventory))
	changed := []Entry{}
	deleted := []string{}
	ids := make([]string, 0, len(inventory))
	for id := range inventory {
		ids = append(ids, id)
	}
	sort.Strings(ids)
	for _, id := range ids {
		if err := ctx.Err(); err != nil {
			return nil, stats, err
		}
		sig := inventory[id]
		m, isDirty := dirty[id]
		if e, ok := old[id]; ok && e.Signature == sig && !isDirty {
			next[id] = e
			stats.Reused++
			continue
		}
		var e Entry
		if isDirty && m.hint != nil && m.hint.Signature == sig {
			e = *m.hint
			stats.Published++
		} else {
			if err := checkAllowed(ctx, allowed); err != nil {
				return nil, stats, err
			}
			e, err = l.read(ctx, l.directory, id, sig)
			if err != nil {
				return nil, stats, err
			}
			stats.Decoded++
		}
		next[id] = e
		changed = append(changed, e)
	}
	for id := range old {
		if _, ok := inventory[id]; !ok {
			deleted = append(deleted, id)
		}
	}
	sort.Strings(deleted)
	if publish {
		if err := checkAllowed(ctx, allowed); err != nil {
			return nil, stats, err
		}
	}
	after, err := Inventory(ctx, l.directory)
	if err != nil {
		return nil, stats, err
	}
	if !sameInventory(inventory, after) || !l.unchanged(g) {
		return nil, stats, ErrChanged
	}
	if publish {
		if err := checkAllowed(ctx, allowed); err != nil {
			return nil, stats, err
		}
		if err := l.store.Apply(ctx, changed, deleted); err != nil {
			return nil, stats, err
		}
		l.acknowledge(dirty)
	}
	// A publication racing an in-process mutation is not claimed current. The
	// notification remains queued and the next refresh fixes that row.
	if !l.unchanged(g) {
		return nil, stats, ErrChanged
	}
	stats.Deleted = len(deleted)
	result := visible(next)
	stats.Hidden = len(next) - len(result)
	return result, stats, nil
}

// RecoverLibrary is a separate explicit maintenance operation. The caller must
// close its library before invoking it. Healthy databases and unknown errors
// are preserved. No session or other database is read/written by quarantine.
func RecoverLibrary(ctx context.Context, dataDirectory string, allowed func() bool) (string, error) {
	if err := checkAllowed(ctx, allowed); err != nil {
		return "", err
	}
	dataDirectory, err := CatalogDirectory(dataDirectory)
	if err != nil {
		return "", err
	}
	lease, err := AcquireDirectoryLease(dataDirectory)
	if err != nil {
		return "", err
	}
	release := true
	defer func() {
		if release {
			_ = lease.Close()
		} else {
			retainLease(lease)
		}
	}()
	pending, err := RecoveryPending(dataDirectory)
	if err != nil {
		return "", err
	}
	guard := func() bool { return checkAllowed(ctx, allowed) == nil }
	if pending {
		return Quarantine(dataDirectory, nil, guard)
	}
	// Open must not create a database during recovery.
	if err := CheckOwnership(dataDirectory); err != nil {
		return "", err
	}
	s, cause := Open(ctx, dataDirectory)
	if errors.Is(cause, ErrCloseFailed) {
		release = false
		return "", cause
	}
	if cause == nil {
		cause = s.CheckHealth(ctx)
		if err := s.Close(); err != nil {
			release = false
			return "", err
		}
	}
	if !IsCorruption(cause) {
		if cause == nil {
			return "", errors.New("session catalog is healthy")
		}
		return "", cause
	}
	return Quarantine(dataDirectory, cause, guard)
}
