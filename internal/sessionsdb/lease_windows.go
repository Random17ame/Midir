package sessionsdb

import (
	"errors"
	"os"
	"syscall"
	"unsafe"
)

var lockProc = syscall.NewLazyDLL("kernel32.dll").NewProc("LockFileEx")
var unlockProc = syscall.NewLazyDLL("kernel32.dll").NewProc("UnlockFileEx")

func lockFile(f *os.File) error {
	var o syscall.Overlapped
	r, _, e := lockProc.Call(f.Fd(), 3, 0, 1, 0, uintptr(unsafe.Pointer(&o)))
	if r == 0 {
		return e
	}
	return nil
}
func unlockFile(f *os.File) error {
	var o syscall.Overlapped
	r, _, e := unlockProc.Call(f.Fd(), 0, 1, 0, uintptr(unsafe.Pointer(&o)))
	if r == 0 {
		return e
	}
	return nil
}

// Windows does not expose portable directory fsync through os.File.Sync.
// The manifest is flushed; interrupted process recovery is supported, but
// power-loss ordering of directory metadata is not asserted on Windows.
func syncDirectory(string) error { return nil }

func singleLink(f *os.File) error {
	var info syscall.ByHandleFileInformation
	if e := syscall.GetFileInformationByHandle(syscall.Handle(f.Fd()), &info); e != nil {
		return e
	}
	if info.NumberOfLinks != 1 {
		return errors.New("session-library file has multiple hard links")
	}
	return nil
}
