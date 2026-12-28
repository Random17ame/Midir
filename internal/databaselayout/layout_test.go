package databaselayout

import (
	"os"
	"path/filepath"
	"testing"
)

func TestResolve(t *testing.T) {
	root := t.TempDir()
	root, err := Root(root)
	if err != nil {
		t.Fatal(err)
	}
	for _, k := range []Kind{Players, Leaderboards} {
		dir, err := Resolve(root, k)
		if err != nil || dir != filepath.Join(root, "databases", k.Folder) {
			t.Fatal(dir, err)
		}
		legacy := filepath.Join(root, k.Filename)
		next := filepath.Join(dir, k.Filename)
		if err = os.WriteFile(legacy, []byte("legacy"), 0600); err != nil {
			t.Fatal(err)
		}
		if got, e := Resolve(root, k); e != nil || got != root {
			t.Fatal(got, e)
		}
		if err = os.WriteFile(next, []byte("destination"), 0600); err != nil {
			t.Fatal(err)
		}
		if _, e := Resolve(root, k); e == nil {
			t.Fatal("conflict accepted")
		}
		if err = os.Remove(next); err != nil {
			t.Fatal(err)
		}
		if err = os.Rename(legacy, next); err != nil {
			t.Fatal(err)
		}
		if got, e := Resolve(root, k); e != nil || got != dir {
			t.Fatal(got, e)
		}
		if err = os.WriteFile(legacy+"-wal", []byte("orphan"), 0600); err != nil {
			t.Fatal(err)
		}
		if _, e := Resolve(root, k); e == nil {
			t.Fatal("orphaned legacy sidecar ignored")
		}
		if err = os.Remove(legacy + "-wal"); err != nil {
			t.Fatal(err)
		}
	}
}
func TestRedirectedDestination(t *testing.T) {
	root := t.TempDir()
	other := t.TempDir()
	if err := os.Symlink(other, filepath.Join(root, "databases")); err != nil {
		t.Skip(err)
	}
	if _, err := Resolve(root, Players); err == nil {
		t.Fatal("redirect accepted")
	}
}
