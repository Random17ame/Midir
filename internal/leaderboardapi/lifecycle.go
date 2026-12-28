package leaderboardapi

import (
	"context"
	"errors"
	"net/http"
	"path/filepath"
	"sync"

	db "github.com/Marcentus/Midir/internal/leaderboarddb"
)

// Lifecycle is the exclusive owner of the dedicated store and all workspaces.
// A storage failure is a leaderboard-specific HTTP
// error, not an application startup failure. All methods are serialized with
// recovery/close; capture locks are never held across these calls.
type Lifecycle struct {
	mu          sync.Mutex
	directory   string
	sessions    Sessions
	guard       Guard
	arcana      []string
	lease       *db.DirectoryLease
	store       *db.Store
	api         *API
	handler     http.Handler
	closed      bool
	closeFailed bool
}

func NewLifecycle(directory string, sessions Sessions, guard Guard, arcana []string) (*Lifecycle, error) {
	absolute, err := filepath.Abs(directory)
	if err != nil {
		return nil, err
	}
	return &Lifecycle{directory: absolute, sessions: sessions, guard: guard, arcana: append([]string(nil), arcana...)}, nil
}
func (l *Lifecycle) ensureLease() error {
	if l.lease != nil {
		return nil
	}
	lease, err := db.AcquireDirectoryLease(l.directory)
	if err != nil {
		return err
	}
	l.lease = lease
	return nil
}
func (l *Lifecycle) open(ctx context.Context) error {
	if l.closed || l.closeFailed {
		return errors.New("leaderboard lifecycle closed")
	}
	if l.store != nil {
		return nil
	}
	if err := l.ensureLease(); err != nil {
		return err
	}
	s, err := db.Open(ctx, l.directory)
	if err != nil {
		if errors.Is(err, db.ErrCloseFailed) {
			l.closeFailed = true
		}
		return err
	}
	l.store = s
	l.api = New(s, l.sessions, l.guard, l.arcana)
	l.api.EnableWorkspaces(func(ctx context.Context) (Workspace, error) { return db.NewWorkspace(ctx, s, l.directory) })
	l.handler = l.api.Handler()
	return nil
}
func (l *Lifecycle) closeStore() error {
	if l.api != nil {
		l.api.Close()
		l.api = nil
		l.handler = nil
	}
	if l.store != nil {
		if err := l.store.Close(); err != nil {
			l.closeFailed = true
			return err
		}
		l.store = nil
	}
	return nil
}
func (l *Lifecycle) Close() error {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.closed = true
	if l.closeFailed {
		return errors.New("leaderboard close previously failed")
	}
	if err := l.closeStore(); err != nil {
		return err
	}
	if l.lease != nil {
		e := l.lease.Close()
		l.lease = nil
		return e
	}
	return nil
}
func (l *Lifecycle) reason() string {
	if l.guard == nil {
		return "Live session state is unavailable."
	}
	return l.guard()
}
func (l *Lifecycle) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.closed || l.closeFailed {
		storage(w, errors.New("closed"))
		return
	}
	if r.URL.Path == "/recovery" && r.Method == http.MethodPost {
		l.recover(w, r)
		return
	}
	err := l.open(r.Context())
	// Status also surfaces corruption discovered after a successful open.
	if err == nil && r.Method == http.MethodGet && r.URL.Path == "/status" {
		_, _, err = l.store.Status(r.Context())
	}
	if err != nil {
		if r.Method == http.MethodGet && r.URL.Path == "/status" {
			pending := errors.Is(err, db.ErrRecoveryPending)
			recoverable := pending || db.IsCorruption(err)
			liveReason := l.reason()
			reason := liveReason
			if reason == "" {
				if recoverable {
					reason = "Leaderboard storage needs explicit recovery before updating."
				} else {
					reason = "Leaderboard storage is unavailable; inspect the database files."
				}
			}
			reply(w, 200, map[string]any{"storageAvailable": false, "recoveryAvailable": recoverable, "recoveryPending": pending, "schemaVersion": db.SchemaVersion, "scoringVersion": db.ScoringVersion, "updateAllowed": false, "reason": reason, "liveSessionReason": liveReason})
			return
		}
		storage(w, err)
		return
	}
	l.handler.ServeHTTP(w, r)
}
func (l *Lifecycle) recover(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Confirm bool `json:"confirm"`
	}
	if !decode(w, r, &body) {
		return
	}
	if !body.Confirm {
		bad(w, "Explicit recovery confirmation required.")
		return
	}
	if reason := l.reason(); reason != "" {
		fail(w, 409, "live_session", reason)
		return
	}
	if l.api != nil && l.api.Busy() {
		fail(w, 409, "operation_busy", "Cancel or finish the leaderboard operation first.")
		return
	}
	if err := l.ensureLease(); err != nil {
		storage(w, err)
		return
	}
	pending, err := db.RecoveryPending(l.directory)
	if err != nil {
		storage(w, err)
		return
	}
	var cause error
	if !pending {
		cause = l.open(r.Context())
		if cause == nil {
			cause = l.store.CheckHealth(r.Context())
		}
		if cause == nil {
			fail(w, 409, "database_healthy", "Leaderboard database is healthy; use Update or Rebuild.")
			return
		}
		if !db.IsCorruption(cause) {
			fail(w, 503, "recovery_unsafe", "Database corruption or ownership could not be established; files were not reset.")
			return
		}
	}
	if reason := l.reason(); reason != "" {
		fail(w, 409, "live_session", reason)
		return
	}
	if err = l.closeStore(); err != nil {
		storage(w, err)
		return
	}
	folder, err := db.Quarantine(l.directory, cause, func() bool { return r.Context().Err() == nil && l.reason() == "" })
	if err != nil {
		if errors.Is(err, db.ErrPublicationInterrupted) {
			fail(w, 409, "recovery_interrupted", "Recovery paused; resume explicitly after clearing the live session.")
			return
		}
		storage(w, err)
		return
	}
	// Do not create a replacement while combat starts. A subsequent explicit
	// Update can open the clean store and calculate all missing saved records.
	if l.reason() != "" || r.Context().Err() != nil {
		reply(w, 200, map[string]any{"quarantine": folder, "reindexRequired": true, "storageAvailable": false})
		return
	}
	if err = l.open(r.Context()); err != nil {
		storage(w, err)
		return
	}
	reply(w, 200, map[string]any{"quarantine": folder, "reindexRequired": true, "storageAvailable": true, "revision": 0})
}

// Busy includes a mutation lease but not a completed disposable historical range.
func (a *API) Busy() bool { a.mu.Lock(); defer a.mu.Unlock(); a.expire(); return a.op != nil }
