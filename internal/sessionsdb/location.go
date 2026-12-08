package sessionsdb

import (
	"fmt"
	"os"
	"path/filepath"
)

// CatalogDirectory keeps the database, its WAL, lock and recovery artifacts
// together, outside the recordings and separate from the other databases.
// Only the application root may be resolved through a symlink. Do not follow
// links placed in the managed storage hierarchy.
func CatalogDirectory(root string) (string, error) {
	abs, err := filepath.Abs(root)
	if err != nil {
		return "", err
	}
	dir, err := filepath.EvalSymlinks(abs)
	if err != nil {
		return "", err
	}
	for _, name := range []string{"databases", "sessions"} {
		dir = filepath.Join(dir, name)
		if err := os.Mkdir(dir, 0700); err != nil && !os.IsExist(err) {
			return "", err
		}
		info, err := os.Lstat(dir)
		if err != nil {
			return "", err
		}
		if !info.IsDir() || info.Mode()&os.ModeSymlink != 0 {
			return "", fmt.Errorf("unsafe catalog directory: %s", dir)
		}
		// Also reject redirects such as Windows junctions, even if the platform
		// reports them as directories.
		resolved, err := filepath.EvalSymlinks(dir)
		if err != nil {
			return "", err
		}
		if filepath.Clean(resolved) != filepath.Clean(dir) {
			return "", fmt.Errorf("redirected catalog directory: %s", dir)
		}
	}
	return dir, nil
}
