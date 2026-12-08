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
	var info syscall.ByHandleFileInformation
	if e = syscall.GetFileInformationByHandle(syscall.Handle(f.Fd()), &info); e != nil {
		return e
	}
	if info.NumberOfLinks != 1 {
		return errors.New("database file has multiple hard links")
	}
	return nil
}
