// Package leaderboarddb is the first, deliberately unconnected stage of the
// persistent Midir leaderboard. It stores results of the existing TS scorer;
// it never reads or writes NDJSON, capture state, or dilmeter.db.
package leaderboarddb

import (
	"context"
	"database/sql"
	_ "embed"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"path/filepath"
	"strings"
	"sync"
)

const Filename = "leaderboards.db"
const SchemaVersion = 1
const ScoringVersion = 7
const applicationID = 0x4d4c4244 // MLBD
const maxSafeInteger = 9007199254740991

var ErrCloseFailed = errors.New("leaderboard connection could not be safely closed")
var ErrRevision = errors.New("leaderboard index changed; refresh before writing")
var ErrIncompatible = errors.New("incompatible leaderboard database; do not modify automatically")

//go:embed schema.sql
var schema string

//go:embed query.sql
var queryTemplate string

// Optional fields match v7 rather than inventing missing provenance.
type Record struct {
	PlayerName     string  `json:"playerName"`
	PlayerID       *string `json:"playerId,omitempty"`
	PlayerKey      string  `json:"playerKey"`
	ArcanaName     string  `json:"arcanaName"`
	Category       string  `json:"timeShiftCategory"`
	Damage         float64 `json:"damage"`
	Hits           int64   `json:"hits"`
	StartMs        int64   `json:"startMs"`
	EndMs          int64   `json:"endMs"`
	SessionID      string  `json:"sessionId"`
	SessionName    string  `json:"sessionName"`
	SessionStartMs *int64  `json:"sessionStartMs,omitempty"`
}

type Recording struct {
	SessionID        string   `json:"sessionId"`
	Signature        string   `json:"signature"`
	RecordingStartMs int64    `json:"recordingStartMs"`
	RecordingID      *string  `json:"recordingId,omitempty"`
	SessionName      string   `json:"sessionName"`
	Records          []Record `json:"records"`
}

type Result struct {
	Record
	Signature        string  `json:"signature"`
	RecordingStartMs int64   `json:"recordingStartMs"`
	RecordingID      *string `json:"recordingId,omitempty"`
}

// Bounds are resolved in the browser using its local calendar/DST rules.
// Nil means open. Scope never alters the primary index.
type Query struct {
	Arcana             string
	Category           string
	DurationMs         int64
	FromMs             *int64
	ThroughExclusiveMs *int64
	PlayerKey          string // required for History; normalized by the existing TS code
}

type Store struct {
	mu   sync.Mutex
	db   *sql.DB
	conn *sql.Conn // pinned to keep connection-local foreign_keys/busy_timeout
}

// Open uses the SQLite driver already registered by Midir (modernc.org/sqlite).
// No routing or startup integration is enabled at this checkpoint.
func Open(ctx context.Context, directory string) (*Store, error) {
	path, err := filepath.Abs(filepath.Join(directory, Filename))
	if err != nil {
		return nil, err
	}
	if pending, err := RecoveryPending(directory); err != nil {
		return nil, err
	} else if pending {
		return nil, ErrRecoveryPending
	}
	if present, err := validatePaths(directory); err != nil {
		return nil, err
	} else if present {
		if err = CheckOwnership(directory); err != nil {
			return nil, err
		}
	}
	db, err := sql.Open("sqlite", path)
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(1)
	c, err := db.Conn(ctx)
	if err != nil {
		if closeErr := db.Close(); closeErr != nil {
			return nil, ErrCloseFailed
		}
		return nil, err
	}
	s := &Store{db: db, conn: c}
	if err = s.initialize(ctx); err != nil {
		if closeErr := s.Close(); closeErr != nil {
			return nil, ErrCloseFailed
		}
		return nil, err
	}
	return s, nil
}

func (s *Store) initialize(ctx context.Context) error {
	c := s.conn
	if _, err := c.ExecContext(ctx, "PRAGMA busy_timeout=3000"); err != nil {
		return err
	}
	var app, version, objects int
	if err := c.QueryRowContext(ctx, "PRAGMA application_id").Scan(&app); err != nil {
		return err
	}
	if err := c.QueryRowContext(ctx, "PRAGMA user_version").Scan(&version); err != nil {
		return err
	}
	if err := c.QueryRowContext(ctx, "SELECT count(*) FROM sqlite_master WHERE name NOT LIKE 'sqlite_%'").Scan(&objects); err != nil {
		return err
	}
	if app == 0 && version == 0 && objects == 0 {
		tx, err := c.BeginTx(ctx, nil)
		if err != nil {
			return err
		}
		defer tx.Rollback()
		// Each statement is executed separately; do not depend on driver-specific multi-statement support.
		for _, stmt := range strings.Split(schema, ";") {
			if strings.TrimSpace(stmt) != "" {
				if _, err = tx.ExecContext(ctx, stmt); err != nil {
					return err
				}
			}
		}
		if _, err = tx.ExecContext(ctx, fmt.Sprintf("PRAGMA application_id=%d", applicationID)); err != nil {
			return err
		}
		if _, err = tx.ExecContext(ctx, fmt.Sprintf("PRAGMA user_version=%d", SchemaVersion)); err != nil {
			return err
		}
		if err = tx.Commit(); err != nil {
			return err
		}
	} else if app != applicationID || version != SchemaVersion {
		return ErrIncompatible
	}
	var scorer int
	if err := c.QueryRowContext(ctx, "SELECT scoring_version FROM metadata WHERE singleton=1").Scan(&scorer); err != nil {
		return err
	}
	if scorer != ScoringVersion {
		return ErrIncompatible
	}
	if _, err := c.ExecContext(ctx, "PRAGMA foreign_keys=ON"); err != nil {
		return err
	}
	var fk int
	if err := c.QueryRowContext(ctx, "PRAGMA foreign_keys").Scan(&fk); err != nil {
		return err
	}
	if fk != 1 {
		return errors.New("foreign keys unavailable")
	}
	var journal string
	if err := c.QueryRowContext(ctx, "PRAGMA journal_mode=WAL").Scan(&journal); err != nil {
		return err
	}
	if journal != "wal" {
		return errors.New("WAL unavailable")
	}
	// FULL keeps derived index commits durable. No settings touch the player DB.
	_, err := c.ExecContext(ctx, "PRAGMA synchronous=FULL")
	return err
}

func (s *Store) Close() error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.conn == nil {
		return nil
	}
	err := s.conn.Close()
	s.conn = nil
	return errors.Join(err, s.db.Close())
}

func validDuration(n int64) bool  { return n == 10000 || n == 30000 || n == 60000 }
func validCategory(s string) bool { return s == "with-time-shift" || s == "without-time-shift" }
func validSessionID(s string) bool {
	return strings.HasSuffix(s, ".ndjson") && !strings.EqualFold(s, "live-session.ndjson") && s == filepath.Base(s) && !strings.ContainsAny(s, "/\\:\x00")
}

// ValidateRecording checks the same structural invariants used for writes.
func ValidateRecording(r Recording) error {
	if !validSessionID(r.SessionID) || r.RecordingStartMs < 0 || r.RecordingStartMs > maxSafeInteger {
		return errors.New("invalid saved recording identity/date")
	}
	var sig []json.RawMessage
	if json.Unmarshal([]byte(r.Signature), &sig) != nil || len(sig) != 5 {
		return errors.New("invalid v7 recording signature")
	}
	var id string
	var seconds int64
	if json.Unmarshal(sig[0], &id) != nil || id != r.SessionID || string(sig[1]) == "null" || json.Unmarshal(sig[1], &seconds) != nil || seconds < 0 || seconds > maxSafeInteger/1000 || seconds*1000 != r.RecordingStartMs {
		return errors.New("signature does not match recording")
	}
	for _, field := range sig[2:] {
		if string(field) == "null" {
			continue
		}
		var n int64
		if json.Unmarshal(field, &n) != nil || n < 0 || n > maxSafeInteger {
			return errors.New("invalid signature metadata")
		}
	}
	if r.Records == nil {
		return errors.New("records must be an explicit array, including empty recordings")
	}
	type key struct {
		player, arcana, cat string
		duration            int64
	}
	seen := map[key]bool{}
	for _, b := range r.Records {
		if b.SessionID != r.SessionID || strings.TrimSpace(b.PlayerName) == "" || strings.TrimSpace(b.PlayerKey) == "" || strings.TrimSpace(b.ArcanaName) == "" || b.ArcanaName == "Mixed" || !validCategory(b.Category) || b.StartMs <= 0 || b.StartMs > maxSafeInteger || b.EndMs <= b.StartMs || b.EndMs > maxSafeInteger || !validDuration(b.EndMs-b.StartMs) || b.Hits <= 0 || b.Hits > maxSafeInteger || b.Damage <= 0 || math.IsNaN(b.Damage) || math.IsInf(b.Damage, 0) || (b.SessionStartMs != nil && (*b.SessionStartMs <= 0 || *b.SessionStartMs > maxSafeInteger)) {
			return errors.New("invalid burst record")
		}
		k := key{b.PlayerKey, b.ArcanaName, b.Category, b.EndMs - b.StartMs}
		if seen[k] {
			return errors.New("duplicate per-recording winner")
		}
		seen[k] = true
	}
	return nil
}

func validateRecording(r Recording) error { return ValidateRecording(r) }

func revision(ctx context.Context, c interface {
	QueryRowContext(context.Context, string, ...any) *sql.Row
}) (int64, error) {
	var v int64
	err := c.QueryRowContext(ctx, "SELECT revision FROM metadata WHERE singleton=1").Scan(&v)
	return v, err
}
func (s *Store) Revision(ctx context.Context) (int64, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.conn == nil {
		return 0, sql.ErrConnDone
	}
	return revision(ctx, s.conn)
}

// ReplaceRecording replaces exactly one saved recording, including zero winners.
// Callers must supply the verified current file signature and expected revision.
// Future HTTP layer must enforce authoritative file/Arcana/normalization checks
// and the live-session gate; this storage layer does not trust an HTTP caller.
func (s *Store) ReplaceRecording(ctx context.Context, r Recording, expected int64) (int64, error) {
	if err := ValidateRecording(r); err != nil {
		return 0, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.conn == nil {
		return 0, sql.ErrConnDone
	}
	tx, err := s.conn.BeginTx(ctx, nil)
	if err != nil {
		return 0, err
	}
	defer tx.Rollback()
	if err = advanceRevision(ctx, tx, expected); err != nil {
		return 0, err
	}
	if err = writeRecording(ctx, tx, r); err != nil {
		return 0, err
	}
	if err = tx.Commit(); err != nil {
		return 0, err
	}
	return expected + 1, nil
}

// writeRecording is shared by incremental writes and atomic workspace publication.
func writeRecording(ctx context.Context, tx *sql.Tx, r Recording) error {
	_, err := tx.ExecContext(ctx, `INSERT INTO recordings(session_id,signature,recording_start_ms,recording_id,session_name) VALUES (?,?,?,?,?)
 ON CONFLICT(session_id) DO UPDATE SET signature=excluded.signature,recording_start_ms=excluded.recording_start_ms,recording_id=excluded.recording_id,session_name=excluded.session_name`, r.SessionID, r.Signature, r.RecordingStartMs, r.RecordingID, r.SessionName)
	if err != nil {
		return err
	}
	var seq int64
	if err = tx.QueryRowContext(ctx, "SELECT seq FROM recordings WHERE session_id=?", r.SessionID).Scan(&seq); err != nil {
		return err
	}
	if _, err = tx.ExecContext(ctx, "DELETE FROM burst_records WHERE recording_seq=?", seq); err != nil {
		return err
	}
	stmt, err := tx.PrepareContext(ctx, `INSERT INTO burst_records(recording_seq,record_seq,player_key,player_name,player_id,arcana_name,category,duration_ms,damage,hits,start_ms,end_ms,session_name,session_start_ms) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
	if err != nil {
		return err
	}
	defer stmt.Close()
	for i, b := range r.Records {
		if _, err = stmt.ExecContext(ctx, seq, i, b.PlayerKey, b.PlayerName, b.PlayerID, b.ArcanaName, b.Category, b.EndMs-b.StartMs, b.Damage, b.Hits, b.StartMs, b.EndMs, b.SessionName, b.SessionStartMs); err != nil {
			return err
		}
	}
	return nil
}
func advanceRevision(ctx context.Context, tx *sql.Tx, expected int64) error {
	result, err := tx.ExecContext(ctx, "UPDATE metadata SET revision=revision+1 WHERE singleton=1 AND revision=?", expected)
	if err != nil {
		return err
	}
	n, err := result.RowsAffected()
	if err != nil {
		return err
	}
	if n != 1 {
		return ErrRevision
	}
	return nil
}

// DeleteRecording is intentionally not a filesystem operation. API integration
// will verify actual deletion before calling it; stale clients cannot prune data.
func (s *Store) DeleteRecording(ctx context.Context, id string, expected int64) (int64, error) {
	if !validSessionID(id) {
		return 0, errors.New("invalid saved recording ID")
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.conn == nil {
		return 0, sql.ErrConnDone
	}
	tx, err := s.conn.BeginTx(ctx, nil)
	if err != nil {
		return 0, err
	}
	defer tx.Rollback()
	if err = advanceRevision(ctx, tx, expected); err != nil {
		return 0, err
	}
	if _, err = tx.ExecContext(ctx, "DELETE FROM recordings WHERE session_id=?", id); err != nil {
		return 0, err
	}
	if err = tx.Commit(); err != nil {
		return 0, err
	}
	return expected + 1, nil
}

func querySQL(q Query, history bool) (string, []any, error) {
	if strings.TrimSpace(q.Arcana) == "" || !validCategory(q.Category) || !validDuration(q.DurationMs) || (q.FromMs != nil && q.ThroughExclusiveMs != nil && *q.FromMs >= *q.ThroughExclusiveMs) || (history && strings.TrimSpace(q.PlayerKey) == "") {
		return "", nil, errors.New("invalid query scope")
	}
	var filters []string
	args := []any{q.Category, q.DurationMs}
	partition := "b.player_key"
	if q.Arcana != "Mixed" {
		filters = append(filters, "b.arcana_name = ?")
		args = append(args, q.Arcana)
	}
	if q.FromMs != nil || q.ThroughExclusiveMs != nil {
		filters = append(filters, "r.recording_start_ms > 0")
	}
	if q.FromMs != nil {
		filters = append(filters, "r.recording_start_ms >= ?")
		args = append(args, *q.FromMs)
	}
	if q.ThroughExclusiveMs != nil {
		filters = append(filters, "r.recording_start_ms < ?")
		args = append(args, *q.ThroughExclusiveMs)
	}
	if history {
		partition = "r.seq"
		filters = append(filters, "b.player_key = ?")
		args = append(args, q.PlayerKey)
	}
	f := ""
	if len(filters) > 0 {
		f = " AND " + strings.Join(filters, " AND ")
	}
	return strings.Replace(strings.Replace(queryTemplate, "/*FILTER*/", f, 1), "/*PARTITION*/", partition, 1), args, nil
}

// Snapshot binds rows to the same read transaction's revision. Multi-duration
// API reads must combine only equal revisions or use a shared read transaction.
type Snapshot struct {
	Revision int64    `json:"revision"`
	Results  []Result `json:"results"`
}

// Rank returns one record per player. Preserve the existing JS localeCompare
// for exact damage/start ties in the presentation layer (SQLite BINARY differs).
func (s *Store) Rank(ctx context.Context, q Query) (Snapshot, error) {
	return s.query(ctx, q, false, 0, 0)
}

// History returns one eligible winner per saved filename, sorted by damage.
// Distinct verified recording identities, source revalidation and report slots
// are a later integration concern; this does not count runs or achievements.
func (s *Store) History(ctx context.Context, q Query) (Snapshot, error) {
	return s.query(ctx, q, true, 0, 0)
}

// HistoryPage fetches at most a bounded page; the HTTP caller binds continuation
// to the returned revision and same scope. One extra row signals more results.
func (s *Store) HistoryPage(ctx context.Context, q Query, limit, offset int) (Snapshot, error) {
	if limit < 1 || limit > 101 || offset < 0 {
		return Snapshot{}, errors.New("invalid history page")
	}
	return s.query(ctx, q, true, limit, offset)
}
func (s *Store) query(ctx context.Context, q Query, history bool, limit, offset int) (Snapshot, error) {
	statement, args, err := querySQL(q, history)
	if err != nil {
		return Snapshot{}, err
	}
	if limit > 0 {
		statement += " LIMIT ? OFFSET ?"
		args = append(args, limit, offset)
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.conn == nil {
		return Snapshot{}, sql.ErrConnDone
	}
	tx, err := s.conn.BeginTx(ctx, nil)
	if err != nil {
		return Snapshot{}, err
	}
	defer tx.Rollback()
	rev, err := revision(ctx, tx)
	if err != nil {
		return Snapshot{}, err
	}
	rows, err := tx.QueryContext(ctx, statement, args...)
	if err != nil {
		return Snapshot{}, err
	}
	defer rows.Close()
	result := []Result{}
	for rows.Next() {
		var r Result
		var duration int64
		err = rows.Scan(&r.SessionID, &r.Signature, &r.RecordingID, &r.RecordingStartMs, &r.PlayerKey, &r.PlayerName, &r.PlayerID, &r.ArcanaName, &r.Category, &duration, &r.Damage, &r.Hits, &r.StartMs, &r.EndMs, &r.SessionName, &r.SessionStartMs)
		if err != nil {
			return Snapshot{}, err
		}
		result = append(result, r)
	}
	if err = rows.Err(); err != nil {
		return Snapshot{}, err
	}
	if err = rows.Close(); err != nil {
		return Snapshot{}, err
	}
	if err = tx.Commit(); err != nil {
		return Snapshot{}, err
	}
	return Snapshot{Revision: rev, Results: result}, nil
}
