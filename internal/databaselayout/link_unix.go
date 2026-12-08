//go:build linux || darwin || freebsd || openbsd || netbsd || dragonfly

package databaselayout

import (
	"errors"
	"os"
	"syscall"
)

func checkSingle(path string) error {
	f, e := os.Open(path)
	if e != nil {
		return e
	}
	defer f.Close()
	s, e := f.Stat()
	if e != nil {
		return e
	}
	n, ok := s.Sys().(*syscall.Stat_t)
	if !ok || n.Nlink != 1 {
		return errors.New("database file has multiple or unknown hard links")
	}
	return nil
}
