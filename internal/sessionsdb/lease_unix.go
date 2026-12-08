//go:build linux || darwin || freebsd || openbsd || netbsd || dragonfly

package sessionsdb

import (
	"errors"
	"os"
	"syscall"
)

func lockFile(f *os.File) error   { return syscall.Flock(int(f.Fd()), syscall.LOCK_EX|syscall.LOCK_NB) }
func unlockFile(f *os.File) error { return syscall.Flock(int(f.Fd()), syscall.LOCK_UN) }
func syncDirectory(path string) error {
	f, e := os.Open(path)
	if e != nil {
		return e
	}
	defer f.Close()
	return f.Sync()
}

func singleLink(f *os.File) error {
	st, e := f.Stat()
	if e != nil {
		return e
	}
	native, ok := st.Sys().(*syscall.Stat_t)
	if !ok || native.Nlink != 1 {
		return errors.New("session-library file has multiple or unknown hard links")
	}
	return nil
}
