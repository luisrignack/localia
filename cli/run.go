package main

import (
	"context"
	"fmt"
	"os/exec"
	"strings"
	"time"
)

// runCommand ejecuta un comando del sistema en la carpeta de trabajo.
// La confirmación ya ocurrió en el agente. Este es el paso más riesgoso:
// por eso el agente pide confirmación y el comando corre en la carpeta.
func (w *Workspace) runCommand(args map[string]any) (string, error) {
	cmdStr := strings.TrimSpace(strArg(args, "command"))
	if cmdStr == "" {
		return "", fmt.Errorf("falta el comando")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, "sh", "-c", cmdStr)
	cmd.Dir = w.root
	out, err := cmd.CombinedOutput()
	text := strings.TrimSpace(string(out))
	if err != nil {
		if text == "" {
			text = err.Error()
		}
		return fmt.Sprintf("El comando terminó con error: %s\n%s", err, text), nil
	}
	if len(text) > 8000 {
		text = text[len(text)-8000:]
	}
	if text == "" {
		text = "(sin salida)"
	}
	return text, nil
}

var _ = fmt.Sprintf
