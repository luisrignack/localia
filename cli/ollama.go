package main

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"
)

// OllamaClient habla con Ollama o con otro servidor que exponga la misma
// API (/api/chat y /api/tags). No usa la API propia del servidor de Localia.
type OllamaClient struct {
	base string
	http *http.Client
}

func NewOllamaClient(base string) *OllamaClient {
	return &OllamaClient{
		base: strings.TrimRight(base, "/"),
		http: &http.Client{Timeout: 10 * time.Minute},
	}
}

// ModelInfo es un modelo instalado en Ollama.
type ModelInfo struct {
	Name         string   `json:"name"`
	Capabilities []string `json:"capabilities,omitempty"`
}

// Message es un mensaje de chat. ToolName se usa en los resultados de
// herramientas (role "tool") cuando el modelo las pide.
type Message struct {
	Role      string     `json:"role"`
	Content   string     `json:"content"`
	ToolName  string     `json:"tool_name,omitempty"`
	ToolCalls []ToolCall `json:"tool_calls,omitempty"`
}

type ToolCall struct {
	Function FunctionCall `json:"function"`
}

type FunctionCall struct {
	Name      string         `json:"name"`
	Arguments map[string]any `json:"arguments"`
}

// ToolDef describe una herramienta al modelo.
type ToolDef struct {
	Type     string      `json:"type"`
	Function FunctionDef `json:"function"`
}

type FunctionDef struct {
	Name        string         `json:"name"`
	Description string         `json:"description"`
	Parameters  map[string]any `json:"parameters"`
}

type ChatRequest struct {
	Model    string         `json:"model"`
	Messages []Message      `json:"messages"`
	Stream   bool           `json:"stream"`
	Tools    []ToolDef      `json:"tools,omitempty"`
	Options  map[string]any `json:"options,omitempty"`
}

type ChatResponse struct {
	Message Message `json:"message"`
}

// ToolDefinitions devuelve las herramientas que el CLI ofrece al modelo.
// Todas quedan confinadas a la carpeta de trabajo (ver Workspace).
func ToolDefinitions() []ToolDef {
	str := map[string]any{"type": "string"}
	obj := func(props map[string]any, required ...string) map[string]any {
		m := map[string]any{"type": "object", "properties": props}
		if len(required) > 0 {
			m["required"] = required
		}
		return m
	}
	return []ToolDef{
		{Type: "function", Function: FunctionDef{
			Name:        "list_dir",
			Description: "Lista los archivos y carpetas de una ruta dentro de la carpeta de trabajo.",
			Parameters:  obj(map[string]any{"path": str}, "path"),
		}},
		{Type: "function", Function: FunctionDef{
			Name:        "read_file",
			Description: "Lee el contenido de un archivo de texto dentro de la carpeta de trabajo.",
			Parameters:  obj(map[string]any{"path": str}, "path"),
		}},
		{Type: "function", Function: FunctionDef{
			Name:        "write_file",
			Description: "Escribe (crea o sobrescribe) un archivo dentro de la carpeta de trabajo.",
			Parameters: obj(map[string]any{
				"path":    str,
				"content": str,
			}, "path", "content"),
		}},
		{Type: "function", Function: FunctionDef{
			Name:        "mkdir",
			Description: "Crea una carpeta (con sus padres) dentro de la carpeta de trabajo.",
			Parameters:  obj(map[string]any{"path": str}, "path"),
		}},
		{Type: "function", Function: FunctionDef{
			Name:        "run_command",
			Description: "Ejecuta un comando del sistema en la carpeta de trabajo. Úsalo solo si la tarea lo pide.",
			Parameters:  obj(map[string]any{"command": str}, "command"),
		}},
	}
}

// ListModels pide /api/tags.
func (c *OllamaClient) ListModels(ctx context.Context) ([]ModelInfo, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, c.base+"/api/tags", nil)
	if err != nil {
		return nil, err
	}
	resp, err := c.http.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		body, _ := io.ReadAll(io.LimitReader(resp.Body, 4096))
		return nil, fmt.Errorf("HTTP %d: %s", resp.StatusCode, strings.TrimSpace(string(body)))
	}
	var out struct {
		Models []ModelInfo `json:"models"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&out); err != nil {
		return nil, err
	}
	return out.Models, nil
}

// Chat pide /api/chat (sin streaming).
func (c *OllamaClient) Chat(ctx context.Context, payload ChatRequest) (*ChatResponse, error) {
	raw, err := json.Marshal(payload)
	if err != nil {
		return nil, err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.base+"/api/chat", bytes.NewReader(raw))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := c.http.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		body, _ := io.ReadAll(io.LimitReader(resp.Body, 8192))
		return nil, fmt.Errorf("HTTP %d: %s", resp.StatusCode, strings.TrimSpace(string(body)))
	}
	var out ChatResponse
	if err := json.NewDecoder(resp.Body).Decode(&out); err != nil {
		return nil, err
	}
	return &out, nil
}
