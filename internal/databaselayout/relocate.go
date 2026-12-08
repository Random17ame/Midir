package databaselayout

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"os"
	"path/filepath"

	lb "github.com/Marcentus/Midir/internal/leaderboarddb"
)

// Relocate must be called in explicit offline maintenance mode, with every Midir
// instance and database viewer closed. Existing leaderboard leases supply an
// additional check; SQLite refuses switching journal mode if another connection
// holds it. Each completed move is a same-filesystem rename of the checkpointed
// database, not a copy of only the main file while WAL contains committed data.
// No session files or legacy trackerdb.db are touched. The two moves are
// independent, so a failure on one never rolls back a successful earlier move.
func Relocate(ctx context.Context, root string, k Kind) (bool, error) {
	abs, err := Root(root)
	if err != nil {
		return false, err
	}
	dst, err := Destination(abs, k)
	if err != nil {
		return false, err
	}
	dir, err := Resolve(abs, k)
	if err != nil {
		return false, err
	}
	if dir != abs {
		return false, nil
	}
	old := filepath.Join(abs, k.Filename)
	next := filepath.Join(dst, k.Filename)
	if ok, e := regular(old); e != nil || !ok {
		return false, errors.Join(errors.New("legacy database main file missing"), e)
	}
	var oldLease, newLease *lb.DirectoryLease
	if k == Leaderboards {
		oldLease, err = lb.AcquireDirectoryLease(abs)
		if err != nil {
			return false, err
		}
		defer oldLease.Close()
		newLease, err = lb.AcquireDirectoryLease(dst)
		if err != nil {
			return false, err
		}
		defer newLease.Close()
		if pending, e := lb.RecoveryPending(abs); pending || e != nil {
			return false, errors.Join(errors.New("finish legacy leaderboard recovery before relocating"), e)
		}
		if err = lb.CheckOwnership(abs); err != nil {
			return false, err
		}
	}
	for _, suffix := range []string{"", "-wal", "-shm", "-journal"} {
		path := old + suffix
		if ok, e := regular(path); e != nil {
			return false, e
		} else if ok {
			if e = checkSingle(path); e != nil {
				return false, e
			}
		}
	}
	if err = checkpoint(ctx, old, k); err != nil {
		return false, err
	}
	for _, suffix := range []string{"-wal", "-shm", "-journal"} {
		if present, e := regular(old + suffix); present || e != nil {
			return false, errors.Join(errors.New("SQLite auxiliary files remain; close all database users and retry"), e)
		}
	}
	if present, e := Present(dst, k); present || e != nil {
		return false, errors.Join(errors.New("destination database already exists"), e)
	}
	if err = os.Rename(old, next); err != nil {
		return false, err
	}
	// No error after publication may cause a caller to recreate the source.
	return true, nil
}
func checkpoint(ctx context.Context, path string, k Kind) (err error) {
	db, err := sql.Open("sqlite", path)
	if err != nil {
		return err
	}
	db.SetMaxOpenConns(1)
	defer func() { err = errors.Join(err, db.Close()) }()
	if _, err = db.ExecContext(ctx, "PRAGMA busy_timeout=1500"); err != nil {
		return err
	}
	if k == Players {
		var app, tables int
		if err = db.QueryRowContext(ctx, "PRAGMA application_id").Scan(&app); err != nil {
			return err
		}
		if err = db.QueryRowContext(ctx, "SELECT count(*) FROM sqlite_master WHERE type='table' AND name IN ('players','system_metadata')").Scan(&tables); err != nil {
			return err
		}
		if app != 0 || tables != 2 {
			return errors.New("unrecognized player database; do not relocate")
		}
		for _, query := range []string{"SELECT id,name,race_id FROM players LIMIT 0", "SELECT key,value FROM system_metadata LIMIT 0"} {
			rows, e := db.QueryContext(ctx, query)
			if e != nil {
				return e
			}
			if e = rows.Close(); e != nil {
				return e
			}
		}
	}
	var health string
	if err = db.QueryRowContext(ctx, "PRAGMA quick_check").Scan(&health); err != nil {
		return err
	}
	if health != "ok" {
		return fmt.Errorf("database integrity check failed: %s", health)
	}
	var busy, logPages, checkpointed int
	if err = db.QueryRowContext(ctx, "PRAGMA wal_checkpoint(TRUNCATE)").Scan(&busy, &logPages, &checkpointed); err != nil {
		return err
	}
	if busy != 0 {
		return errors.New("database still in use; close every Midir instance")
	}
	var mode string
	if err = db.QueryRowContext(ctx, "PRAGMA journal_mode=DELETE").Scan(&mode); err != nil {
		return err
	}
	if mode != "delete" {
		return errors.New("could not exit WAL mode; database still in use")
	}
	return nil
}
