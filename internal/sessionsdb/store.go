package sessionsdb

import (
	"context"
	"database/sql"
	_ "embed"
	"encoding/json"
	"errors"
	"fmt"
	"path/filepath"
	"strings"
	"sync"
)

//go:embed schema.sql
var schema string

// Separate ownership lock, connections and application ID. Callers must use
// Library for automatic reconciliation; Store never opens the logs directory.
type Store struct {
	mu       sync.Mutex
	db       *sql.DB
	conn     *sql.Conn
	closeErr error
}

func Open(ctx context.Context, directory string) (*Store, error) {
	if pending, err := RecoveryPending(directory); err != nil {
		return nil, err
	} else if pending {
		return nil, ErrRecoveryPending
	}
	if present, err := validatePaths(directory); err != nil {
		return nil, err
	} else if present {
		if err := CheckOwnership(directory); err != nil {
			return nil, err
		}
	}
	path, err := filepath.Abs(filepath.Join(directory, Filename))
	if err != nil {
		return nil, err
	}
	db, err := sql.Open("sqlite", path)
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(1)
	c, err := db.Conn(ctx)
	if err != nil {
		if db.Close() != nil {
			return nil, ErrCloseFailed
		}
		return nil, err
	}
	s := &Store{db: db, conn: c}
	if err = s.initialize(ctx); err != nil {
		if s.Close() != nil {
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
		for _, stmt := range strings.Split(schema, ";") {
			if strings.TrimSpace(stmt) != "" {
				if _, err := tx.ExecContext(ctx, stmt); err != nil {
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
	var journal string
	if err := c.QueryRowContext(ctx, "PRAGMA journal_mode=WAL").Scan(&journal); err != nil {
		return err
	}
	if journal != "wal" {
		return errors.New("WAL unavailable")
	}
	_, err := c.ExecContext(ctx, "PRAGMA synchronous=FULL")
	return err
}

// Bind the derived index to the source library. Moving the source or opening
// a different logs directory invalidates only this catalog, not recordings.
func (s *Store) bindDirectory(ctx context.Context, directory string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.conn == nil {
		return errors.New("session catalog closed")
	}
	var old string
	err := s.conn.QueryRowContext(ctx, "SELECT logs_directory FROM catalog_metadata WHERE singleton=1").Scan(&old)
	if err == nil && old == directory {
		return nil
	}
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return err
	}
	tx, err := s.conn.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err = tx.ExecContext(ctx, "DELETE FROM sessions"); err != nil {
		return err
	}
	if _, err = tx.ExecContext(ctx, "INSERT INTO catalog_metadata(singleton,logs_directory) VALUES(1,?) ON CONFLICT(singleton) DO UPDATE SET logs_directory=excluded.logs_directory", directory); err != nil {
		return err
	}
	return tx.Commit()
}

func (s *Store) Close() error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.conn == nil {
		return s.closeErr
	}
	err := s.conn.Close()
	s.conn = nil
	s.closeErr = errors.Join(err, s.db.Close())
	return s.closeErr
}

const selectCatalog = "SELECT filename,size,modified_ns,start_time,recording_id,metadata FROM sessions ORDER BY start_time DESC,filename"
const upsertEntry = `INSERT INTO sessions(filename,size,modified_ns,start_time,recording_id,metadata) VALUES(?,?,?,?,?,?) ON CONFLICT(filename) DO UPDATE SET size=excluded.size,modified_ns=excluded.modified_ns,start_time=excluded.start_time,recording_id=excluded.recording_id,metadata=excluded.metadata`

func recordingID(e Entry) string {
	if e.Metadata.Summary != nil {
		return e.Metadata.Summary.RecordingID
	}
	return ""
}
func validate(e Entry) error {
	if !validID(e.ID) || e.Signature.Size < 0 || e.Metadata.StartTime < 0 {
		return errors.New("invalid catalog entry")
	}
	if h := e.Metadata.Summary; h != nil && (h.StartTime != e.Metadata.StartTime || h.Name != e.Metadata.Name || h.StartTime <= 0) {
		return errors.New("inconsistent catalog metadata")
	}
	return nil
}
func (s *Store) Catalog(ctx context.Context) (map[string]Entry, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.conn == nil {
		return nil, errors.New("session catalog closed")
	}
	rows, err := s.conn.QueryContext(ctx, selectCatalog)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	result := map[string]Entry{}
	for rows.Next() {
		var e Entry
		var start int64
		var rid, raw string
		if err := rows.Scan(&e.ID, &e.Signature.Size, &e.Signature.ModifiedNs, &start, &rid, &raw); err != nil {
			return nil, err
		}
		if err := json.Unmarshal([]byte(raw), &e.Metadata); err != nil {
			return nil, fmt.Errorf("invalid derived metadata: %w", err)
		}
		if err := validate(e); err != nil {
			return nil, err
		}
		if start != e.Metadata.StartTime || rid != recordingID(e) {
			return nil, errors.New("inconsistent derived metadata")
		}
		result[e.ID] = e
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return result, nil
}

// One transaction for the changed rows and confirmed deletions. No warm-index
// rewrite. A failed write preserves the last completed index.
func (s *Store) Apply(ctx context.Context, changed []Entry, deleted []string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.conn == nil {
		return errors.New("session catalog closed")
	}
	if len(changed) == 0 && len(deleted) == 0 {
		return ctx.Err()
	}
	tx, err := s.conn.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	for _, id := range deleted {
		if !validID(id) {
			return errors.New("invalid catalog deletion")
		}
		if _, err := tx.ExecContext(ctx, "DELETE FROM sessions WHERE filename=?", id); err != nil {
			return err
		}
	}
	for _, e := range changed {
		if err := validate(e); err != nil {
			return err
		}
		b, err := json.Marshal(e.Metadata)
		if err != nil {
			return err
		}
		if _, err = tx.ExecContext(ctx, upsertEntry, e.ID, e.Signature.Size, e.Signature.ModifiedNs, e.Metadata.StartTime, recordingID(e), string(b)); err != nil {
			return err
		}
	}
	return tx.Commit()
}
