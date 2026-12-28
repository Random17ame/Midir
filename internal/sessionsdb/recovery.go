package sessionsdb

// Recovery is deliberately explicit. The lifecycle owner must hold the directory
// lease and close all SQLite connections before calling quarantine.
import (
	"context"
	"crypto/sha256"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
)

var ErrUnknownOwnership = errors.New("session-library file ownership cannot be established")
var ErrRecoveryPending = errors.New("session-library quarantine is incomplete; explicit recovery required")
var ErrCorrupt = errors.New("session-library integrity check failed")

const recoveryMarker = ".session-library-recovery.json"

var databaseNames = []string{Filename + "-wal", Filename + "-shm", Filename + "-journal", Filename}

// SQLite's primary result code occupies the low byte of the extended code.
// Do not match error strings, or classify BUSY, IOERR, FULL, CANTOPEN, etc.
func IsCorruption(err error) bool {
	if errors.Is(err, ErrCorrupt) {
		return true
	}
	var coded interface{ Code() int }
	if errors.As(err, &coded) {
		c := coded.Code() & 255
		return c == 11 || c == 26
	}
	return false
}

// CheckOwnership uses the SQLite file header without opening SQLite or replaying
// a foreign journal. An unreadable/overwritten header is intentionally not proof
// of ownership, even if the filename is correct.
func CheckOwnership(directory string) error {
	path := filepath.Join(directory, Filename)
	if present, err := existsRegular(path); err != nil {
		return err
	} else if !present {
		return os.ErrNotExist
	}
	f, err := os.Open(path)
	if err != nil {
		return err
	}
	defer f.Close()
	var h [100]byte
	if _, err = io.ReadFull(f, h[:]); err != nil {
		if errors.Is(err, io.EOF) || errors.Is(err, io.ErrUnexpectedEOF) {
			return ErrUnknownOwnership
		}
		return err
	}
	if string(h[:16]) != "SQLite format 3\x00" {
		return ErrUnknownOwnership
	}
	if binary.BigEndian.Uint32(h[68:72]) != applicationID {
		return ErrIncompatible
	}
	// Do not recover or migrate a newer/foreign schema automatically.
	if binary.BigEndian.Uint32(h[60:64]) != SchemaVersion {
		return ErrIncompatible
	}
	return nil
}

// CheckHealth is explicitly invoked for recovery, not every ranking request.
func (s *Store) CheckHealth(ctx context.Context) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.conn == nil {
		return errors.New("session-library connection closed")
	}
	rows, err := s.conn.QueryContext(ctx, "PRAGMA quick_check")
	if err != nil {
		return err
	}
	defer rows.Close()
	n := 0
	bad := false
	for rows.Next() {
		var result string
		if err = rows.Scan(&result); err != nil {
			return err
		}
		n++
		if result != "ok" {
			bad = true
		}
	}
	if err = rows.Err(); err != nil {
		return err
	}
	if bad {
		return ErrCorrupt
	}
	if n != 1 {
		return errors.New("unexpected integrity check response")
	}
	return nil
}

type recoveryEntry struct {
	Name   string `json:"name"`
	SHA256 string `json:"sha256"`
}
type recoveryPlan struct {
	Version   int             `json:"version"`
	Directory string          `json:"directory"`
	Files     []recoveryEntry `json:"files"`
}

func existsRegular(path string) (bool, error) {
	st, e := os.Lstat(path)
	if os.IsNotExist(e) {
		return false, nil
	}
	if e != nil {
		return false, e
	}
	if !st.Mode().IsRegular() {
		return false, fmt.Errorf("not a regular file: %s", filepath.Base(path))
	}
	f, e := os.Open(path)
	if e != nil {
		return false, e
	}
	defer f.Close()
	actual, e := f.Stat()
	if e != nil {
		return false, e
	}
	if !os.SameFile(st, actual) {
		return false, errors.New("file changed during path validation")
	}
	if e = singleLink(f); e != nil {
		return false, e
	}
	return true, nil
}
func RecoveryPending(directory string) (bool, error) {
	return existsRegular(filepath.Join(directory, recoveryMarker))
}

// Validate all named files before opening or moving anything. Also reject any
// aliases to the existing player database or its sidecars.
func validatePaths(directory string) (bool, error) {
	var seen []os.FileInfo
	for _, name := range []string{"dilmeter.db", "dilmeter.db-wal", "dilmeter.db-shm", "dilmeter.db-journal", "leaderboards.db", "leaderboards.db-wal", "leaderboards.db-shm", "leaderboards.db-journal"} {
		if st, e := os.Stat(filepath.Join(directory, name)); e == nil {
			seen = append(seen, st)
		} else if !os.IsNotExist(e) {
			return false, e
		}
	}
	main := false
	side := false
	for _, name := range databaseNames {
		p := filepath.Join(directory, name)
		present, e := existsRegular(p)
		if e != nil {
			return false, e
		}
		if !present {
			continue
		}
		st, e := os.Lstat(p)
		if e != nil {
			return false, e
		}
		for _, prev := range seen {
			if os.SameFile(st, prev) {
				return false, errors.New("session-library path aliases another database file")
			}
		}
		seen = append(seen, st)
		if name == Filename {
			main = true
		} else {
			side = true
		}
	}
	if !main && side {
		return false, errors.New("orphan session-library auxiliary files; manual inspection required")
	}
	return main, nil
}
func hashFile(path string) (string, error) {
	ok, e := existsRegular(path)
	if e != nil {
		return "", e
	}
	if !ok {
		return "", os.ErrNotExist
	}
	f, e := os.Open(path)
	if e != nil {
		return "", e
	}
	defer f.Close()
	h := sha256.New()
	if _, e = io.Copy(h, f); e != nil {
		return "", e
	}
	return hex.EncodeToString(h.Sum(nil)), nil
}
func readPlan(directory string) (recoveryPlan, error) {
	var plan recoveryPlan
	path := filepath.Join(directory, recoveryMarker)
	ok, e := existsRegular(path)
	if e != nil {
		return plan, e
	}
	if !ok {
		return plan, os.ErrNotExist
	}
	f, e := os.Open(path)
	if e != nil {
		return plan, e
	}
	defer f.Close()
	d := json.NewDecoder(io.LimitReader(f, 8193))
	d.DisallowUnknownFields()
	if e = d.Decode(&plan); e != nil {
		return plan, e
	}
	if d.Decode(new(any)) != io.EOF {
		return plan, errors.New("invalid recovery journal")
	}
	if plan.Version != 1 || !strings.HasPrefix(plan.Directory, ".session-library-quarantine-") || filepath.Base(plan.Directory) != plan.Directory || strings.ContainsAny(plan.Directory, "/\\:") || len(plan.Files) == 0 || len(plan.Files) > 4 {
		return plan, errors.New("invalid recovery journal")
	}
	pos := 0
	for _, entry := range plan.Files {
		for pos < len(databaseNames) && databaseNames[pos] != entry.Name {
			pos++
		}
		if pos == len(databaseNames) {
			return plan, errors.New("invalid quarantine membership")
		}
		pos++
		b, e := hex.DecodeString(entry.SHA256)
		if e != nil || len(b) != 32 {
			return plan, errors.New("invalid quarantine hash")
		}
	}
	if plan.Files[len(plan.Files)-1].Name != Filename {
		return plan, errors.New("recovery journal lacks main database")
	}
	st, e := os.Lstat(filepath.Join(directory, plan.Directory))
	if e != nil {
		return plan, e
	}
	if !st.IsDir() || st.Mode()&os.ModeSymlink != 0 {
		return plan, errors.New("invalid quarantine directory")
	}
	return plan, nil
}
func writePlan(directory string, plan recoveryPlan) error {
	f, e := os.CreateTemp(directory, ".session-library-recovery-tmp-")
	if e != nil {
		return e
	}
	defer os.Remove(f.Name())
	defer f.Close()
	if e = json.NewEncoder(f).Encode(plan); e != nil {
		return e
	}
	if e = f.Sync(); e != nil {
		return e
	}
	if e = f.Close(); e != nil {
		return e
	}
	if e = os.Rename(f.Name(), filepath.Join(directory, recoveryMarker)); e != nil {
		return e
	}
	return syncDirectory(directory)
}

// Quarantine preserves all bytes. On an interrupted move, a durable journal
// blocks normal opening; the next explicit recovery validates hashes and resumes.
// Never call for an unclassified error. No SQLite connection may remain open.
func Quarantine(directory string, cause error, allowed func() bool) (string, error) {
	if allowed == nil || !allowed() {
		return "", ErrPublicationInterrupted
	}
	pending, e := RecoveryPending(directory)
	if e != nil {
		return "", e
	}
	var plan recoveryPlan
	if !pending {
		if !IsCorruption(cause) {
			return "", errors.New("recovery requires recognized corruption")
		}
		main, err := validatePaths(directory)
		if err != nil {
			return "", err
		}
		if !main {
			return "", os.ErrNotExist
		}
		if err = CheckOwnership(directory); err != nil {
			return "", err
		}
		dir, err := os.MkdirTemp(directory, ".session-library-quarantine-")
		if err != nil {
			return "", err
		}
		plan = recoveryPlan{Version: 1, Directory: filepath.Base(dir)}
		for _, name := range databaseNames {
			p := filepath.Join(directory, name)
			ok, err := existsRegular(p)
			if err != nil {
				return "", err
			}
			if !ok {
				continue
			}
			hash, err := hashFile(p)
			if err != nil {
				return "", err
			}
			plan.Files = append(plan.Files, recoveryEntry{name, hash})
		}
		if !allowed() {
			return "", ErrPublicationInterrupted
		}
		if err = writePlan(directory, plan); err != nil {
			return "", err
		}
	} else {
		plan, e = readPlan(directory)
		if e != nil {
			return "", e
		}
	}
	dest := filepath.Join(directory, plan.Directory)
	// Verify entire set before any further move. Unlisted new files block recovery.
	membership := map[string]bool{}
	for _, entry := range plan.Files {
		membership[entry.Name] = true
	}
	for _, name := range databaseNames {
		if !membership[name] {
			for _, dir := range []string{directory, dest} {
				ok, err := existsRegular(filepath.Join(dir, name))
				if err != nil {
					return "", err
				}
				if ok {
					return "", errors.New("unexpected database file during recovery")
				}
			}
		}
	}
	for _, entry := range plan.Files {
		src, tgt := filepath.Join(directory, entry.Name), filepath.Join(dest, entry.Name)
		a, err := existsRegular(src)
		if err != nil {
			return "", err
		}
		b, err := existsRegular(tgt)
		if err != nil {
			return "", err
		}
		if a == b {
			return "", errors.New("ambiguous quarantine membership")
		}
		p := src
		if b {
			p = tgt
		}
		hash, err := hashFile(p)
		if err != nil {
			return "", err
		}
		if hash != entry.SHA256 {
			return "", errors.New("database file changed during recovery")
		}
		if entry.Name == Filename {
			if err = CheckOwnership(filepath.Dir(p)); err != nil {
				return "", err
			}
		}
	}
	for _, entry := range plan.Files {
		if !allowed() {
			return "", ErrPublicationInterrupted
		}
		src, tgt := filepath.Join(directory, entry.Name), filepath.Join(dest, entry.Name)
		ok, err := existsRegular(src)
		if err != nil {
			return "", err
		}
		if !ok {
			continue
		}
		if err = os.Rename(src, tgt); err != nil {
			return "", err
		}
		if err = syncDirectory(dest); err != nil {
			return "", err
		}
		if err = syncDirectory(directory); err != nil {
			return "", err
		}
	}
	if err := os.Remove(filepath.Join(directory, recoveryMarker)); err != nil {
		return "", err
	}
	if err := syncDirectory(directory); err != nil {
		return "", err
	}
	return plan.Directory, nil
}
