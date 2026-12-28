package main

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/Marcentus/Midir/internal/sessionsdb"
)

func validSavedSessionFilename(id string) bool {
	return strings.HasSuffix(id, ".ndjson") && !strings.EqualFold(id, liveSessionFilename) && filepath.Base(id) == id && !strings.ContainsAny(id, "/\\:\x00")
}

// Attach before HTTP serving; no header decoding starts from constructors.
func (sm *SessionManager) openSessionLibrary(ctx context.Context, dataDirectory string) error {
	if sm.sessionLibrary != nil {
		return errors.New("session catalog already attached")
	}
	l, err := sessionsdb.OpenLibrary(ctx, dataDirectory, sm.logDirectory)
	if err != nil {
		return err
	}
	sm.sessionLibrary = l
	return nil
}
func (sm *SessionManager) notifyLibraryChange(id string) {
	if sm.sessionLibrary != nil {
		sm.sessionLibrary.Notify(id, nil)
	}
}
func compactLibrarySummary(data SessionSummaryData) *sessionsdb.Summary {
	s := &sessionsdb.Summary{RecordingID: data.RecordingID, HealingIncomplete: data.HealingIncomplete, Name: data.Name, StartTime: data.StartTime, Duration: data.Duration, TotalDamage: data.TotalDamage, TotalHealing: data.TotalHealing}
	for _, p := range data.Players {
		s.Players = append(s.Players, sessionsdb.Player{ID: p.ID, Name: p.Name, DPS: p.DPS, ArcanaName: p.ArcanaName, TotalDamage: p.TotalDamage, TotalHealing: p.TotalHealing})
	}
	for _, e := range data.Enemies {
		s.Enemies = append(s.Enemies, sessionsdb.Enemy{Name: e.Name, RaceID: e.RaceID, TotalDamage: e.TotalDamage})
	}
	return s
}
func (sm *SessionManager) notifyLibrarySave(id string, data SessionSummaryData, published os.FileInfo) {
	if sm.sessionLibrary == nil {
		return
	}
	// Stat the just-published file, not its large summary header. No SQL or
	// scan in this hook. The next allowed reconciliation persists the hint.
	info, err := os.Lstat(filepath.Join(sm.logDirectory, id))
	if err != nil || published == nil || !info.Mode().IsRegular() || !os.SameFile(info, published) || info.Size() != published.Size() || !info.ModTime().Equal(published.ModTime()) {
		sm.notifyLibraryChange(id)
		return
	}
	e := sessionsdb.Entry{ID: id, Signature: sessionsdb.Signature{Size: info.Size(), ModifiedNs: info.ModTime().UnixNano()}, Metadata: sessionsdb.Metadata{Name: data.Name, StartTime: data.StartTime, Summary: compactLibrarySummary(data)}}
	sm.sessionLibrary.Notify(id, &e)
}
func sessionFromCatalog(e sessionsdb.Entry) *Session {
	s := &Session{ID: e.ID, Name: e.Metadata.Name, StartTime: e.Metadata.StartTime, FileSize: e.Signature.Size, ModifiedMs: time.Unix(0, e.Signature.ModifiedNs).UnixMilli()}
	if h := e.Metadata.Summary; h != nil {
		data := &SessionSummaryData{RecordingID: h.RecordingID, HealingIncomplete: h.HealingIncomplete, Name: h.Name, StartTime: h.StartTime, Duration: h.Duration, TotalDamage: h.TotalDamage, TotalHealing: h.TotalHealing}
		for _, p := range h.Players {
			data.Players = append(data.Players, SessionSummaryPlayer{ID: p.ID, Name: p.Name, DPS: p.DPS, ArcanaName: p.ArcanaName, ArcanaIcon: arcanaNameToIcon[p.ArcanaName], TotalDamage: p.TotalDamage, TotalHealing: p.TotalHealing})
		}
		for _, e := range h.Enemies {
			race, name := e.RaceID, e.Name
			if race == 0 && strings.HasPrefix(name, "Unknown Race (") {
				if n, err := strconv.ParseUint(strings.TrimSuffix(strings.TrimPrefix(name, "Unknown Race ("), ")"), 10, 32); err == nil {
					race = uint32(n)
				}
			}
			if race != 0 {
				name = getRaceName(race)
			} // resolve current registry on every display, not at cache creation
			data.Enemies = append(data.Enemies, SessionSummaryEnemy{Name: name, RaceID: race, TotalDamage: e.TotalDamage})
		}
		s.Summary = data
	}
	return s
}

// No sm.mu lock during inventory, decoding or SQLite. Guard must be cheap and
// cooperative (e.g. retained encounter data). Old route remains available.
func (sm *SessionManager) indexedSessions(ctx context.Context, allowed func() bool) ([]*Session, sessionsdb.Stats, error) {
	if sm.sessionLibrary == nil {
		return nil, sessionsdb.Stats{}, errors.New("session catalog unavailable")
	}
	rows, stats, err := sm.sessionLibrary.Reconcile(ctx, allowed)
	if err != nil {
		return nil, stats, err
	}
	result := make([]*Session, 0, len(rows))
	for _, row := range rows {
		result = append(result, sessionFromCatalog(row))
	}
	return result, stats, nil
}

// The existing array API stays fresh for export validation and run counting.
// Only the drawer may return a deliberately stale snapshot. No capture lock is
// held across catalog operations or fallback decoding.
type sessionCatalogResponse struct {
	Sessions []*Session `json:"sessions"`
	State    string     `json:"state"`
	Message  string     `json:"message,omitempty"`
}

func catalogSessions(rows []sessionsdb.Entry) []*Session {
	result := make([]*Session, 0, len(rows))
	for _, row := range rows {
		result = append(result, sessionFromCatalog(row))
	}
	return result
}

func (sm *SessionManager) readSessionCatalog(ctx context.Context, allowed func() bool, drawer bool) (sessionCatalogResponse, error) {
	result := sessionCatalogResponse{Sessions: []*Session{}, State: "current"}
	// Prefer a transactional refresh. During retained live combat a read-only
	// verified inventory can still reuse unchanged rows and exact save hints.
	if sm.sessionLibrary != nil {
		if allowed() {
			rows, stats, err := sm.indexedSessions(ctx, allowed)
			if err == nil {
				result.Sessions = rows
				logger.Printf("Session catalog: reused=%d decoded=%d saved=%d deleted=%d", stats.Reused, stats.Decoded, stats.Published, stats.Deleted)
				return result, nil
			}
			if ctx.Err() != nil {
				return result, ctx.Err()
			}
			logger.Printf("Session catalog reconciliation: %v", err)
		}
		rows, stats, err := sm.sessionLibrary.Current(ctx, func() bool { return !drawer || allowed() })
		if err == nil {
			result.Sessions = catalogSessions(rows)
			if stats.Decoded+stats.Published+stats.Deleted > 0 {
				result.State = "deferred"
				result.Message = "Session list is current; catalog maintenance is pending."
			}
			return result, nil
		}
		if ctx.Err() != nil {
			return result, ctx.Err()
		}
		if drawer && !allowed() {
			cached, cacheErr := sm.sessionLibrary.Cached(ctx)
			if cacheErr == nil {
				result.Sessions = catalogSessions(cached)
			}
			result.State = "stale"
			result.Message = "Session refresh paused during retained live encounter data. Save or clear the live session to refresh."
			return result, nil
		}
	}
	if drawer && !allowed() {
		result.State = "stale"
		result.Message = "Session catalog unavailable; file scan deferred until the live session is clear."
		return result, nil
	}
	// Storage failures must not make recordings inaccessible. Decode compact
	// headers directly; if a file cannot be read with the catalog's stricter
	// rules, retain the existing legacy listing behavior.
	rows, err := sm.scanCompactSessions(ctx, func() bool { return !drawer || allowed() })
	if errors.Is(err, sessionsdb.ErrPublicationInterrupted) && drawer {
		result.State = "stale"
		result.Message = "Session refresh paused during retained live encounter data."
		return result, nil
	}
	if err != nil && ctx.Err() == nil && !errors.Is(err, sessionsdb.ErrChanged) {
		if drawer && !allowed() {
			result.State = "stale"
			result.Message = "Session refresh paused during retained live encounter data."
			return result, nil
		}
		rows, err = sm.scanLegacySessions(ctx, func() bool { return !drawer || allowed() })
		if errors.Is(err, sessionsdb.ErrPublicationInterrupted) && drawer {
			result.State = "stale"
			result.Message = "Session refresh paused during retained live encounter data."
			return result, nil
		}
		for _, row := range rows {
			if row.Summary != nil {
				compact := sessionListSummary(*row.Summary)
				row.Summary = &compact
			}
		}
	}
	if err != nil {
		return result, err
	}
	if rows != nil {
		result.Sessions = rows
	}
	result.State = "fallback"
	result.Message = "Session database unavailable or refresh incomplete; listing recordings directly."
	return result, nil
}

func (sm *SessionManager) scanCompactSessions(ctx context.Context, allowed func() bool) ([]*Session, error) {
	inventory, err := sessionsdb.Inventory(ctx, sm.logDirectory)
	if err != nil {
		return nil, err
	}
	result := make([]*Session, 0, len(inventory))
	for id, sig := range inventory {
		if err := ctx.Err(); err != nil {
			return nil, err
		}
		if !allowed() {
			return nil, sessionsdb.ErrPublicationInterrupted
		}
		e, err := sessionsdb.Read(ctx, sm.logDirectory, id, sig)
		if err != nil {
			return nil, err
		}
		if e.Metadata.StartTime > 0 {
			result = append(result, sessionFromCatalog(e))
		}
	}
	after, err := sessionsdb.Inventory(ctx, sm.logDirectory)
	if err != nil {
		return nil, err
	}
	if len(after) != len(inventory) {
		return nil, sessionsdb.ErrChanged
	}
	for id, sig := range inventory {
		if next, ok := after[id]; !ok || next != sig {
			return nil, sessionsdb.ErrChanged
		}
	}
	sort.Slice(result, func(i, j int) bool {
		if result[i].StartTime == result[j].StartTime {
			return result[i].ID < result[j].ID
		}
		return result[i].StartTime > result[j].StartTime
	})
	return result, nil
}
