package sessionsdb

import (
	"bytes"
	"context"
	"encoding/binary"
	"errors"
	"os"
	"path/filepath"
	"testing"
)

type testSQLiteCode int

func (c testSQLiteCode) Error() string { return "test SQLite result" }
func (c testSQLiteCode) Code() int     { return int(c) }
func ownedFixture(t *testing.T, dir string) []byte {
	t.Helper()
	b := make([]byte, 512)
	copy(b, "SQLite format 3\x00")
	binary.BigEndian.PutUint32(b[60:64], SchemaVersion)
	binary.BigEndian.PutUint32(b[68:72], applicationID)
	if e := os.WriteFile(filepath.Join(dir, Filename), b, 0600); e != nil {
		t.Fatal(e)
	}
	return b
}
func TestRecoveryClassification(t *testing.T) {
	for _, c := range []int{11, 26, 779} {
		if !IsCorruption(testSQLiteCode(c)) {
			t.Fatal(c)
		}
	}
	for _, c := range []int{5, 6, 8, 10, 13, 14, 19} {
		if IsCorruption(testSQLiteCode(c)) {
			t.Fatal(c)
		}
	}
	if IsCorruption(errors.New("database disk image is malformed")) {
		t.Fatal("string classified")
	}
}
func TestQuarantineResume(t *testing.T) {
	dir := t.TempDir()
	original := ownedFixture(t, dir)
	for _, name := range databaseNames[:3] {
		if e := os.WriteFile(filepath.Join(dir, name), []byte(name), 0600); e != nil {
			t.Fatal(e)
		}
	}
	player := filepath.Join(dir, "dilmeter.db")
	if e := os.WriteFile(player, []byte("player"), 0600); e != nil {
		t.Fatal(e)
	}
	session := filepath.Join(dir, "session-a.ndjson")
	if e := os.WriteFile(session, []byte("recording"), 0600); e != nil {
		t.Fatal(e)
	}
	calls := 0
	_, e := Quarantine(dir, testSQLiteCode(11), func() bool { calls++; return calls <= 3 })
	if !errors.Is(e, ErrPublicationInterrupted) {
		t.Fatal(e)
	}
	if pending, e := RecoveryPending(dir); e != nil || !pending {
		t.Fatal(pending, e)
	}
	p, e := readPlan(dir)
	if e != nil {
		t.Fatal(e)
	}
	if _, e = os.Stat(filepath.Join(dir, p.Directory, databaseNames[0])); e != nil {
		t.Fatal(e)
	}
	if _, e = Open(context.Background(), dir); !errors.Is(e, ErrRecoveryPending) {
		t.Fatal(e)
	}
	folder, e := Quarantine(dir, nil, func() bool { return true })
	if e != nil || folder != p.Directory {
		t.Fatal(folder, e)
	}
	for _, name := range databaseNames {
		if _, e = os.Stat(filepath.Join(dir, name)); !os.IsNotExist(e) {
			t.Fatal(name, e)
		}
		b, e := os.ReadFile(filepath.Join(dir, folder, name))
		want := []byte(name)
		if name == Filename {
			want = original
		}
		if e != nil || !bytes.Equal(b, want) {
			t.Fatal(name, e)
		}
	}
	if pending, e := RecoveryPending(dir); e != nil || pending {
		t.Fatal(pending, e)
	}
	for p, want := range map[string]string{player: "player", session: "recording"} {
		b, e := os.ReadFile(p)
		if e != nil || string(b) != want {
			t.Fatal(p, e)
		}
	}
}
func TestQuarantineRefusesUnsafeFiles(t *testing.T) {
	for _, kind := range []string{"foreign", "unknown", "transient", "orphan", "alias", "leaderboard-alias", "future-schema", "symlink"} {
		t.Run(kind, func(t *testing.T) {
			dir := t.TempDir()
			path := filepath.Join(dir, Filename)
			var cause error = testSQLiteCode(11)
			switch kind {
			case "foreign":
				b := ownedFixture(t, dir)
				binary.BigEndian.PutUint32(b[68:72], 0)
				if e := os.WriteFile(path, b, 0600); e != nil {
					t.Fatal(e)
				}
			case "unknown":
				if e := os.WriteFile(path, []byte("unknown"), 0600); e != nil {
					t.Fatal(e)
				}
			case "transient":
				ownedFixture(t, dir)
				cause = testSQLiteCode(5)
			case "orphan":
				path += "-wal"
				if e := os.WriteFile(path, []byte("orphan"), 0600); e != nil {
					t.Fatal(e)
				}
			case "alias":
				ownedFixture(t, dir)
				if e := os.Link(path, filepath.Join(dir, "dilmeter.db")); e != nil {
					t.Skip(e)
				}
			case "leaderboard-alias":
				ownedFixture(t, dir)
				if e := os.Link(path, filepath.Join(dir, "leaderboards.db")); e != nil {
					t.Skip(e)
				}
			case "future-schema":
				b := ownedFixture(t, dir)
				binary.BigEndian.PutUint32(b[60:64], 99)
				if e := os.WriteFile(path, b, 0600); e != nil {
					t.Fatal(e)
				}
			case "symlink":
				target := filepath.Join(dir, "unrelated")
				if e := os.WriteFile(target, []byte("other"), 0600); e != nil {
					t.Fatal(e)
				}
				if e := os.Symlink(target, path); e != nil {
					t.Skip(e)
				}
			}
			before, e := os.ReadFile(path)
			if e != nil {
				t.Fatal(e)
			}
			if _, e = Quarantine(dir, cause, func() bool { return true }); e == nil {
				t.Fatal("unsafe quarantine")
			}
			after, e := os.ReadFile(path)
			if e != nil || !bytes.Equal(before, after) {
				t.Fatal("modified source", e)
			}
			if pending, e := RecoveryPending(dir); e != nil || pending {
				t.Fatal(pending, e)
			}
		})
	}
}
func TestChangedQuarantineCannotResume(t *testing.T) {
	dir := t.TempDir()
	ownedFixture(t, dir)
	calls := 0
	_, e := Quarantine(dir, ErrCorrupt, func() bool { calls++; return calls < 3 })
	if !errors.Is(e, ErrPublicationInterrupted) {
		t.Fatal(e)
	}
	p := filepath.Join(dir, Filename)
	f, e := os.OpenFile(p, os.O_WRONLY|os.O_APPEND, 0600)
	if e != nil {
		t.Fatal(e)
	}
	_, e = f.Write([]byte("changed"))
	f.Close()
	if e != nil {
		t.Fatal(e)
	}
	if _, e = Quarantine(dir, nil, func() bool { return true }); e == nil {
		t.Fatal("changed file accepted")
	}
}
func TestDirectoryLease(t *testing.T) {
	dir := t.TempDir()
	a, e := AcquireDirectoryLease(dir)
	if e != nil {
		t.Fatal(e)
	}
	if b, e := AcquireDirectoryLease(dir); e == nil {
		b.Close()
		t.Fatal("second owner")
	}
	if e = a.Close(); e != nil {
		t.Fatal(e)
	}
	b, e := AcquireDirectoryLease(dir)
	if e != nil {
		t.Fatal(e)
	}
	if e = b.Close(); e != nil {
		t.Fatal(e)
	}
}

func TestSidecarHardLinkToRecordingRejected(t *testing.T) {
	dir := t.TempDir()
	ownedFixture(t, dir)
	recording := filepath.Join(dir, "session-a.ndjson")
	if err := os.WriteFile(recording, []byte("original event bytes"), 0600); err != nil {
		t.Fatal(err)
	}
	if err := os.Link(recording, filepath.Join(dir, Filename+"-wal")); err != nil {
		t.Skip(err)
	}
	if _, err := Open(context.Background(), dir); err == nil {
		t.Fatal("opened aliased sidecar")
	}
	if _, err := Quarantine(dir, ErrCorrupt, func() bool { return true }); err == nil {
		t.Fatal("quarantined aliased sidecar")
	}
	if b, err := os.ReadFile(recording); err != nil || string(b) != "original event bytes" {
		t.Fatal(b, err)
	}
}
