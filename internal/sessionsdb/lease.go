package sessionsdb

import (
	"errors"
	"os"
	"path/filepath"
)

// All production session-library lifecycle owners must acquire this advisory OS
// lease before opening the database. Never unlink the lock file: doing so could
// permit a second process to lock a different inode. OS releases on process exit.
type DirectoryLease struct{ file *os.File }

func AcquireDirectoryLease(directory string) (*DirectoryLease, error) {
	path := filepath.Join(directory, ".session-library.lock")
	if _, err := existsRegular(path); err != nil {
		return nil, err
	}
	f, err := os.OpenFile(path, os.O_CREATE|os.O_RDWR, 0600)
	if err != nil {
		return nil, err
	}
	st, err := f.Stat()
	if err != nil {
		f.Close()
		return nil, err
	}
	named, err := os.Lstat(path)
	if err != nil || !named.Mode().IsRegular() || !os.SameFile(st, named) {
		f.Close()
		return nil, errors.New("invalid session-library lease file")
	}
	for _, name := range append([]string{"dilmeter.db", "dilmeter.db-wal", "dilmeter.db-shm", "dilmeter.db-journal", "leaderboards.db", "leaderboards.db-wal", "leaderboards.db-shm", "leaderboards.db-journal"}, databaseNames...) {
		if other, e := os.Stat(filepath.Join(directory, name)); e == nil && os.SameFile(st, other) {
			f.Close()
			return nil, errors.New("lease aliases database file")
		}
	}
	if err = singleLink(f); err != nil {
		f.Close()
		return nil, err
	}
	if err = lockFile(f); err != nil {
		f.Close()
		return nil, err
	}
	return &DirectoryLease{f}, nil
}
func (l *DirectoryLease) Close() error {
	if l == nil || l.file == nil {
		return nil
	}
	f := l.file
	l.file = nil
	return errors.Join(unlockFile(f), f.Close())
}
