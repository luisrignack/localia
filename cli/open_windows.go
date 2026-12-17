//go:build windows

package main

import "os"

// openNoFollow en Windows no dispone de O_NOFOLLOW; safePath ya resuelve los
// enlaces antes de llegar aquí.
func openNoFollow(name string, flag int, perm os.FileMode) (*os.File, error) {
	return os.OpenFile(name, flag, perm)
}
