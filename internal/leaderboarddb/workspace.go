package leaderboarddb

import (
	"context"
	"database/sql"
	"errors"
	"os"
	"path/filepath"
)

// RecordingSnapshot reads only one indexed recording, preserving exact winner
// order, nullable fields and empty recordings. No raw session reads.
func (s *Store) RecordingSnapshot(ctx context.Context, id string, expected int64) (Recording, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.conn == nil {
		return Recording{}, sql.ErrConnDone
	}
	tx, err := s.conn.BeginTx(ctx, nil)
	if err != nil {
		return Recording{}, err
	}
	defer tx.Rollback()
	rev, err := revision(ctx, tx)
	if err != nil {
		return Recording{}, err
	}
	if rev != expected {
		return Recording{}, ErrRevision
	}
	r, err := readRecording(ctx, tx, id)
	if err != nil {
		return Recording{}, err
	}
	return r, tx.Commit()
}
func readRecording(ctx context.Context, tx *sql.Tx, id string) (Recording, error) {
	r := Recording{SessionID: id, Records: []Record{}}
	var seq int64
	err := tx.QueryRowContext(ctx, `SELECT seq,signature,recording_start_ms,recording_id,session_name FROM recordings WHERE session_id=?`, id).Scan(&seq, &r.Signature, &r.RecordingStartMs, &r.RecordingID, &r.SessionName)
	if err != nil {
		return Recording{}, err
	}
	rows, err := tx.QueryContext(ctx, `SELECT player_name,player_id,player_key,arcana_name,category,damage,hits,start_ms,end_ms,session_name,session_start_ms FROM burst_records WHERE recording_seq=? ORDER BY record_seq`, seq)
	if err != nil {
		return Recording{}, err
	}
	defer rows.Close()
	for rows.Next() {
		b := Record{SessionID: id}
		if err = rows.Scan(&b.PlayerName, &b.PlayerID, &b.PlayerKey, &b.ArcanaName, &b.Category, &b.Damage, &b.Hits, &b.StartMs, &b.EndMs, &b.SessionName, &b.SessionStartMs); err != nil {
			return Recording{}, err
		}
		r.Records = append(r.Records, b)
	}
	if err = rows.Err(); err != nil {
		return Recording{}, err
	}
	return r, rows.Close()
}

// Workspace is a private disposable SQLite database, never a user path or a
// second raw recording store. The owner must close it when abandoned.
type Workspace struct {
	*Store
	primary   *Store
	directory string
}

func NewWorkspace(ctx context.Context, primary *Store, directory string) (*Workspace, error) {
	if primary == nil {
		return nil, errors.New("missing primary leaderboard")
	}
	dir, err := os.MkdirTemp(directory, ".leaderboard-work-")
	if err != nil {
		return nil, err
	}
	dir, err = filepath.Abs(dir)
	if err != nil {
		return nil, err
	}
	s, err := Open(ctx, dir)
	if err != nil {
		_ = os.RemoveAll(dir)
		return nil, err
	}
	return &Workspace{Store: s, primary: primary, directory: dir}, nil
}
func (w *Workspace) Close() error {
	if err := w.Store.Close(); err != nil {
		return err
	}
	return os.RemoveAll(w.directory)
}

// Publish atomically replaces the primary generation. Keep the main file and
// connection in place (no Windows rename or live WAL-file copying). The primary
// revision advances once; source order is preserved. Only one recording's
// winners are loaded at a time. The API owns both repositories exclusively.
var ErrPublicationInterrupted = errors.New("leaderboard publication interrupted")

func (w *Workspace) Publish(ctx context.Context, expected, stagedRevision int64, allowed func() bool) (int64, error) {
	if allowed == nil || !allowed() {
		return 0, ErrPublicationInterrupted
	}
	p, s := w.primary, w.Store
	if p == s {
		return 0, errors.New("workspace cannot publish itself")
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	s.mu.Lock()
	defer s.mu.Unlock()
	if p.conn == nil || s.conn == nil {
		return 0, sql.ErrConnDone
	}
	source, err := s.conn.BeginTx(ctx, nil)
	if err != nil {
		return 0, err
	}
	defer source.Rollback()
	rev, err := revision(ctx, source)
	if err != nil {
		return 0, err
	}
	if rev != stagedRevision {
		return 0, ErrRevision
	}
	rows, err := source.QueryContext(ctx, `SELECT session_id FROM recordings ORDER BY seq`)
	if err != nil {
		return 0, err
	}
	var ids []string
	for rows.Next() {
		var id string
		if err = rows.Scan(&id); err != nil {
			rows.Close()
			return 0, err
		}
		ids = append(ids, id)
	}
	if err = rows.Err(); err != nil {
		rows.Close()
		return 0, err
	}
	if err = rows.Close(); err != nil {
		return 0, err
	}
	tx, err := p.conn.BeginTx(ctx, nil)
	if err != nil {
		return 0, err
	}
	defer tx.Rollback()
	if err = advanceRevision(ctx, tx, expected); err != nil {
		return 0, err
	}
	if _, err = tx.ExecContext(ctx, `DELETE FROM recordings`); err != nil {
		return 0, err
	}
	for _, id := range ids {
		if !allowed() {
			return 0, ErrPublicationInterrupted
		}
		r, e := readRecording(ctx, source, id)
		if e != nil {
			return 0, e
		}
		if e = ValidateRecording(r); e != nil {
			return 0, e
		}
		if e = writeRecording(ctx, tx, r); e != nil {
			return 0, e
		}
	}
	if !allowed() {
		return 0, ErrPublicationInterrupted
	}
	if err = source.Commit(); err != nil {
		return 0, err
	}
	if !allowed() {
		return 0, ErrPublicationInterrupted
	}
	if err = tx.Commit(); err != nil {
		return 0, err
	}
	return expected + 1, nil
}
