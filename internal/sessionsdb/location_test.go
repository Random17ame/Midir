package sessionsdb

import (
	"os"
	"path/filepath"
	"testing"
)

func TestCatalogDirectory(t *testing.T) {
	root := t.TempDir()
	for _, name := range []string{"dilmeter.db", "leaderboards.db"} {
		if err := os.WriteFile(filepath.Join(root, name), []byte("unchanged"), 0600); err != nil {
			t.Fatal(err)
		}
	}
	dir, err := CatalogDirectory(root)
	if err != nil {
		t.Fatal(err)
	}
	canonical, err := filepath.EvalSymlinks(root)
	if err != nil {
		t.Fatal(err)
	}
	if dir != filepath.Join(canonical, "databases", "sessions") {
		t.Fatal(dir)
	}
	again, err := CatalogDirectory(root)
	if err != nil || again != dir {
		t.Fatal(again, err)
	}
	lease, err := AcquireDirectoryLease(dir)
	if err != nil {
		t.Fatal(err)
	}
	if err := lease.Close(); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(dir, ".session-library.lock")); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Lstat(filepath.Join(root, ".session-library.lock")); !os.IsNotExist(err) {
		t.Fatal("lease outside storage folder", err)
	}
	for _, name := range []string{"dilmeter.db", "leaderboards.db"} {
		b, err := os.ReadFile(filepath.Join(root, name))
		if err != nil || string(b) != "unchanged" {
			t.Fatal(name, err)
		}
	}
}

func TestCatalogDirectoryRejectsFile(t *testing.T) {
	root := t.TempDir()
	if err := os.WriteFile(filepath.Join(root, "databases"), []byte("do not replace"), 0600); err != nil {
		t.Fatal(err)
	}
	if _, err := CatalogDirectory(root); err == nil {
		t.Fatal("accepted non-directory")
	}
}

func TestCatalogDirectoryRejectsRedirect(t *testing.T) {
	for _, nested := range []bool{false, true} {
		root, target := t.TempDir(), t.TempDir()
		path := filepath.Join(root, "databases")
		if nested {
			if err := os.Mkdir(path, 0700); err != nil {
				t.Fatal(err)
			}
			path = filepath.Join(path, "sessions")
		}
		if err := os.Symlink(target, path); err != nil {
			t.Skipf("symlinks unavailable: %v", err)
		}
		if _, err := CatalogDirectory(root); err == nil {
			t.Fatal("accepted redirected catalog path", path)
		}
		entries, err := os.ReadDir(target)
		if err != nil || len(entries) != 0 {
			t.Fatal("wrote to redirect destination", err)
		}
	}
}
