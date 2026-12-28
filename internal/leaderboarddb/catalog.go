package leaderboarddb

import (
	"context"
	"database/sql"
)

// Catalog contains only lightweight provenance, not winner or combat arrays.
type CatalogEntry struct {
	SessionID string `json:"sessionId"`
	Signature string `json:"signature"`
}
type CatalogSnapshot struct {
	Revision int64          `json:"revision"`
	Entries  []CatalogEntry `json:"entries"`
}

func (s *Store) Catalog(ctx context.Context) (CatalogSnapshot, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.conn == nil {
		return CatalogSnapshot{}, sql.ErrConnDone
	}
	tx, err := s.conn.BeginTx(ctx, nil)
	if err != nil {
		return CatalogSnapshot{}, err
	}
	defer tx.Rollback()
	rev, err := revision(ctx, tx)
	if err != nil {
		return CatalogSnapshot{}, err
	}
	rows, err := tx.QueryContext(ctx, "SELECT session_id,signature FROM recordings ORDER BY seq")
	if err != nil {
		return CatalogSnapshot{}, err
	}
	defer rows.Close()
	entries := []CatalogEntry{}
	for rows.Next() {
		var e CatalogEntry
		if err = rows.Scan(&e.SessionID, &e.Signature); err != nil {
			return CatalogSnapshot{}, err
		}
		entries = append(entries, e)
	}
	if err = rows.Err(); err != nil {
		return CatalogSnapshot{}, err
	}
	if err = rows.Close(); err != nil {
		return CatalogSnapshot{}, err
	}
	if err = tx.Commit(); err != nil {
		return CatalogSnapshot{}, err
	}
	return CatalogSnapshot{rev, entries}, nil
}
func (s *Store) Status(ctx context.Context) (int64, int, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.conn == nil {
		return 0, 0, sql.ErrConnDone
	}
	var rev int64
	var count int
	err := s.conn.QueryRowContext(ctx, "SELECT revision,(SELECT count(*) FROM recordings) FROM metadata WHERE singleton=1").Scan(&rev, &count)
	return rev, count, err
}
