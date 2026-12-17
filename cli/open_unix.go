//go:build unix

package main

import (
	"os"
	"syscall"
)

// openNoFollow abre un archivo sin seguir un enlace simbólico en el último
// componente de la ruta.
func openNoFollow(name string, flag int, perm os.FileMode) (*os.File, error) {
	return os.OpenFile(name, flag|syscall.O_NOFOLLOW, perm)
}
