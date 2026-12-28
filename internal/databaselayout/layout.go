// Package databaselayout resolves separate database directories. Existing
// installs keep their original paths until an explicit offline relocation.
package databaselayout

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
)

type Kind struct{ Folder, Filename string }

var Players = Kind{"players", "dilmeter.db"}
var Leaderboards = Kind{"leaderboards", "leaderboards.db"}

func regular(path string) (bool, error) {
	info, err := os.Lstat(path)
	if os.IsNotExist(err) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	if !info.Mode().IsRegular() {
		return false, fmt.Errorf("unsafe database path: %s", path)
	}
	return true, nil
}
func Root(root string) (string, error) {
	a, e := filepath.Abs(root)
	if e != nil {
		return "", e
	}
	return filepath.EvalSymlinks(a)
}
func Destination(root string, k Kind) (string, error) {
	if k != Players && k != Leaderboards {
		return "", errors.New("unknown database kind")
	}
	dir, err := Root(root)
	if err != nil {
		return "", err
	}
	for _, name := range []string{"databases", k.Folder} {
		dir = filepath.Join(dir, name)
		if err = os.Mkdir(dir, 0700); err != nil && !os.IsExist(err) {
			return "", err
		}
		info, err := os.Lstat(dir)
		if err != nil {
			return "", err
		}
		resolved, err := filepath.EvalSymlinks(dir)
		if err != nil {
			return "", err
		}
		if !info.IsDir() || info.Mode()&os.ModeSymlink != 0 || filepath.Clean(resolved) != filepath.Clean(dir) {
			return "", fmt.Errorf("unsafe database directory: %s", dir)
		}
	}
	return dir, nil
}

// A pending recovery journal or orphan auxiliary file is not an empty install.
// Preserve the original location in those cases, letting the owning lifecycle
// diagnose/recover it. Refuse split locations rather than choose arbitrarily.
func Present(dir string, k Kind) (bool, error) {
	found := false
	names := []string{k.Filename, k.Filename + "-wal", k.Filename + "-shm", k.Filename + "-journal"}
	if k == Leaderboards {
		names = append(names, ".leaderboard-recovery.json")
	}
	for _, name := range names {
		p, e := regular(filepath.Join(dir, name))
		if e != nil {
			return false, e
		}
		found = found || p
	}
	return found, nil
}
func Resolve(root string, k Kind) (string, error) {
	abs, err := Root(root)
	if err != nil {
		return "", err
	}
	dst, err := Destination(abs, k)
	if err != nil {
		return "", err
	}
	old, err := Present(abs, k)
	if err != nil {
		return "", err
	}
	next, err := Present(dst, k)
	if err != nil {
		return "", err
	}
	if old && next {
		return "", fmt.Errorf("database exists in both legacy and organized locations (%s); inspect both before starting", k.Filename)
	}
	if old {
		return abs, nil
	}
	return dst, nil
}
