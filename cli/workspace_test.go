package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestSafePathResuelveSymlinks(t *testing.T) {
	base := t.TempDir()
	outside := t.TempDir()
	ws := NewWorkspace(base)

	secret := filepath.Join(outside, "secreto.txt")
	if err := os.WriteFile(secret, []byte("secreto"), 0o600); err != nil {
		t.Fatal(err)
	}

	// Enlace a un archivo fuera de la carpeta: lectura y escritura deben fallar.
	linkFile := filepath.Join(base, "link.txt")
	if err := os.Symlink(secret, linkFile); err != nil {
		t.Skipf("no se pueden crear symlinks: %v", err)
	}
	if _, err := ws.readFile(map[string]any{"path": "link.txt"}); err == nil {
		t.Fatal("readFile debería rechazar un symlink que apunta fuera")
	} else if !strings.Contains(err.Error(), "enlace simbólico") {
		t.Fatalf("error inesperado: %v", err)
	}
	if _, err := ws.writeFile(map[string]any{"path": "link.txt", "content": "x"}); err == nil {
		t.Fatal("writeFile debería rechazar un symlink que apunta fuera")
	}
	if data, _ := os.ReadFile(secret); string(data) != "secreto" {
		t.Fatal("el archivo fuera de la carpeta fue modificado")
	}

	// Directorio enlazado fuera: tampoco se puede atravesar.
	linkDir := filepath.Join(base, "dir")
	if err := os.Symlink(outside, linkDir); err != nil {
		t.Fatal(err)
	}
	if _, err := ws.writeFile(map[string]any{"path": "dir/nuevo.txt", "content": "x"}); err == nil {
		t.Fatal("writeFile debería rechazar un directorio enlazado fuera")
	}
	if _, err := os.Stat(filepath.Join(outside, "nuevo.txt")); !os.IsNotExist(err) {
		t.Fatal("se creó un archivo fuera de la carpeta")
	}

	// Rutas normales siguen funcionando, incluidas las que aún no existen.
	if _, err := ws.writeFile(map[string]any{"path": "sub/nota.txt", "content": "hola"}); err != nil {
		t.Fatalf("writeFile normal falló: %v", err)
	}
	text, err := ws.readFile(map[string]any{"path": "sub/nota.txt"})
	if err != nil || text != "hola" {
		t.Fatalf("readFile normal falló: %q %v", text, err)
	}
	if _, err := ws.readFile(map[string]any{"path": "../fuera.txt"}); err == nil {
		t.Fatal("readFile debería rechazar ..")
	}
}
