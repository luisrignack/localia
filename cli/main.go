// localia-cli: asistente de terminal que habla con Ollama (directo o a
// través del servidor de Localia) y trabaja solo dentro de la carpeta actual.
//
// Uso sin argumentos: modo interactivo. Escribe "salir" para terminar.
// Uso con argumentos: ejecuta la tarea indicada y termina.
//
// La CLI nunca ejecuta una acción sin tu aprobación: cada llamada a una
// herramienta se muestra y pide confirmación si modifica archivos o
// ejecuta un comando.
package main

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"time"
)

const version = "0.1.0"

// SystemPrompt describe el trabajo del agente y sus límites.
const systemPrompt = `Eres un agente de terminal dentro de la carpeta de trabajo del usuario.

Reglas:
- Solo trabajas dentro de la carpeta de trabajo. Nunca salgas de ella con .., con rutas absolutas ni con enlaces simbólicos.
- Usa las herramientas que tienes. No inventes rutas ni contenidos de archivos: léelos con las herramientas.
- run_command ejecuta una shell en esa carpeta y NO está confinado: puede leer o modificar archivos fuera de ella. Pídelo solo si la tarea realmente lo necesita y explica qué hará y por qué.
- Antes de escribir o modificar un archivo, lee el archivo actual si existe.
- No borres nada sin una razón clara en la tarea del usuario.
- Si una herramienta devuelve un error, explica el error y no repitas la misma llamada.
- Responde en español, claro y breve.
`

func main() {
	var (
		ollamaURL  = flag.String("ollama", envOr("LOCALIA_OLLAMA_URL", "http://127.0.0.1:11434"), "URL de Ollama (API /api/chat y /api/tags)")
		model      = flag.String("model", envOr("LOCALIA_MODEL", ""), "modelo a usar; si está vacío, usa el primero con vision o el primero de la lista")
		noConfirm  = flag.Bool("yes", false, "no pedir confirmación antes de ejecutar una acción")
		modelTools = flag.Bool("tools", true, "permitir al modelo pedir herramientas")
		task       = flag.String("task", "", "tarea a ejecutar una sola vez (con esta opción no hay modo interactivo)")
		timeoutSec = flag.Int("timeout", 600, "segundos máximos por turno")
	)
	flag.Parse()

	client := NewOllamaClient(*ollamaURL)

	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	models, err := client.ListModels(ctx)
	cancel()
	if err != nil {
		fmt.Fprintf(os.Stderr, "No se pudo contactar Ollama en %s: %v\n", *ollamaURL, err)
		fmt.Fprintln(os.Stderr, "Revisa que Ollama esté en marcha o pasa -ollama con la URL correcta.")
		os.Exit(1)
	}
	if len(models) == 0 {
		fmt.Fprintln(os.Stderr, "Ollama no tiene modelos instalados.")
		os.Exit(1)
	}

	chosen := *model
	if chosen == "" {
		chosen = pickModel(models)
	}

	workdir, err := os.Getwd()
	if err != nil {
		fmt.Fprintf(os.Stderr, "No se pudo saber la carpeta actual: %v\n", err)
		os.Exit(1)
	}
	ws := NewWorkspace(workdir)

	fmt.Printf("localia-cli %s\n", version)
	fmt.Printf("Modelo: %s  ·  Ollama: %s\n", chosen, *ollamaURL)
	fmt.Printf("Carpeta de trabajo: %s\n", workdir)
	fmt.Printf("Herramientas: %v  ·  Confirmación: %v\n", *modelTools, !*noConfirm)
	fmt.Println("Escribe tu tarea. Escribe «salir» para terminar.")
	fmt.Println()

	agent := &Agent{
		Client:    client,
		Model:     chosen,
		Workspace: ws,
		Confirm:   ConfirmYesNo(!*noConfirm, os.Stdin, os.Stdout),
		UseTools:  *modelTools,
		Timeout:   time.Duration(*timeoutSec) * time.Second,
		Out:       os.Stdout,
	}

	if *task != "" {
		runOnce(agent, *task)
		return
	}

	// Modo interactivo.
	reader := bufio.NewReader(os.Stdin)
	history := []Message{{Role: "system", Content: systemPrompt}}
	for {
		fmt.Print("> ")
		line, err := reader.ReadString('\n')
		line = strings.TrimSpace(line)
		if err != nil && line == "" {
			fmt.Println()
			return
		}
		if line == "" {
			continue
		}
		if line == "salir" || line == "exit" || line == "quit" {
			return
		}
		reply := agent.RunTurn(context.Background(), history, line)
		history = append(history, Message{Role: "user", Content: line})
		history = append(history, Message{Role: "assistant", Content: reply})
		fmt.Println(reply)
		fmt.Println()
	}
}

func runOnce(agent *Agent, task string) {
	history := []Message{{Role: "system", Content: systemPrompt}}
	reply := agent.RunTurn(context.Background(), history, task)
	fmt.Println(reply)
}

func envOr(key, def string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return def
}

func pickModel(models []ModelInfo) string {
	for _, m := range models {
		for _, c := range m.Capabilities {
			if c == "vision" {
				return m.Name
			}
		}
	}
	return models[0].Name
}

// ConfirmYesNo devuelve una función que pregunta por stdin antes de cada acción.
// Si ask es falso, siempre devuelve true.
func ConfirmYesNo(ask bool, in *os.File, out *os.File) func(action string) bool {
	if !ask {
		return func(string) bool { return true }
	}
	return func(action string) bool {
		fmt.Fprint(out, action+"\n¿Ejecutar? [s/N] ")
		var answer string
		fmt.Fscanln(in, &answer)
		answer = strings.ToLower(strings.TrimSpace(answer))
		return answer == "s" || answer == "si" || answer == "sí" || answer == "y" || answer == "yes"
	}
}

// --- Agent ---

// Agent orquesta el bucle modelo <-> herramientas.
type Agent struct {
	Client    *OllamaClient
	Model     string
	Workspace *Workspace
	Confirm   func(action string) bool
	UseTools  bool
	Timeout   time.Duration
	Out       *os.File
}

// RunTurn ejecuta un turno completo: pide al modelo, ejecuta las herramientas
// que pida (con confirmación) y devuelve el texto final.
func (a *Agent) RunTurn(parent context.Context, history []Message, userText string) string {
	ctx := parent
	cancel := context.CancelFunc(func() {})
	if a.Timeout > 0 {
		ctx, cancel = context.WithTimeout(parent, a.Timeout)
	}
	defer cancel()

	messages := append([]Message{}, history...)
	messages = append(messages, Message{Role: "user", Content: userText})

	// El modelo con herramientas puede necesitar varios pasos. Tope: 12 rondas.
	for round := 0; round < 12; round++ {
		var tools []ToolDef
		if a.UseTools {
			tools = ToolDefinitions()
		}
		resp, err := a.Client.Chat(ctx, ChatRequest{
			Model:    a.Model,
			Messages: messages,
			Stream:   false,
			Tools:    tools,
			Options:  map[string]any{"num_ctx": 8192},
		})
		if err != nil {
			return fmt.Sprintf("Error al hablar con el modelo: %v", err)
		}
		if resp.Message.Role == "" {
			resp.Message.Role = "assistant"
		}
		messages = append(messages, resp.Message)

		if len(resp.Message.ToolCalls) == 0 {
			return resp.Message.Content
		}

		for _, call := range resp.Message.ToolCalls {
			note := a.describe(call)
			if !a.Confirm(note) {
				result := "El usuario no aprobó esta acción. No se ejecutó."
				messages = append(messages, Message{Role: "tool", Content: result, ToolName: call.Function.Name})
				fmt.Fprintf(a.Out, "  (saltado: %s)\n", call.Function.Name)
				continue
			}
			result, err := a.Workspace.Execute(call.Function.Name, call.Function.Arguments)
			if err != nil {
				result = "Error: " + err.Error()
			}
			messages = append(messages, Message{Role: "tool", Content: result, ToolName: call.Function.Name})
			fmt.Fprintf(a.Out, "  (%s: %s)\n", call.Function.Name, firstLine(result))
		}
	}
	return "No pude terminar la tarea en el número máximo de pasos. Revisa los cambios ya hechos."
}

func (a *Agent) describe(call ToolCall) string {
	args, _ := json.Marshal(call.Function.Arguments)
	return fmt.Sprintf("Acción del modelo: %s %s", call.Function.Name, string(args))
}

func firstLine(s string) string {
	s = strings.TrimSpace(s)
	if i := strings.IndexByte(s, '\n'); i >= 0 {
		s = s[:i]
	}
	if len(s) > 120 {
		s = s[:120] + "…"
	}
	return s
}

// --- Workspace: herramientas locales con límite a la carpeta ---

// Workspace confina todas las rutas a una carpeta base.
type Workspace struct {
	root     string // absoluta, sin enlaces resueltos
	rootReal string // raíz con enlaces resueltos, para comprobar contención
}

func NewWorkspace(root string) *Workspace {
	abs, err := filepath.Abs(root)
	if err != nil {
		abs = root
	}
	real := abs
	if resolved, err := evalSymlinksAllowMissing(abs); err == nil {
		real = resolved
	}
	return &Workspace{root: abs, rootReal: real}
}

// evalSymlinksAllowMissing resuelve los enlaces simbólicos de la parte
// existente de la ruta y conserva los componentes que aún no existen.
func evalSymlinksAllowMissing(p string) (string, error) {
	resolved, err := filepath.EvalSymlinks(p)
	if err == nil {
		return resolved, nil
	}
	if !errors.Is(err, fs.ErrNotExist) {
		return "", err
	}
	parent := filepath.Dir(p)
	if parent == p {
		return "", err
	}
	realParent, err := evalSymlinksAllowMissing(parent)
	if err != nil {
		return "", err
	}
	return filepath.Join(realParent, filepath.Base(p)), nil
}

// withinRoot indica si real está dentro de root.
func withinRoot(root, real string) bool {
	rel, err := filepath.Rel(root, real)
	if err != nil {
		return false
	}
	return rel != ".." && !strings.HasPrefix(rel, ".."+string(filepath.Separator))
}

// safePath resuelve path dentro de la carpeta base. Rechaza salidas con ..,
// rutas absolutas fuera de la base y enlaces simbólicos que apunten fuera.
// Devuelve la ruta real (con enlaces resueltos) para que las operaciones de
// archivo no vuelvan a seguir un enlace.
func (w *Workspace) safePath(p string) (string, error) {
	if p == "" {
		return "", fmt.Errorf("falta la ruta")
	}
	clean := filepath.Clean(p)
	var full string
	if filepath.IsAbs(clean) {
		full = clean
	} else {
		full = filepath.Join(w.root, clean)
	}
	if !withinRoot(w.root, full) {
		return "", fmt.Errorf("la ruta %q sale de la carpeta de trabajo", p)
	}
	real, err := evalSymlinksAllowMissing(full)
	if err != nil {
		return "", fmt.Errorf("ruta no válida: %s", p)
	}
	if !withinRoot(w.rootReal, real) {
		return "", fmt.Errorf("la ruta %q sale de la carpeta de trabajo mediante un enlace simbólico", p)
	}
	return real, nil
}

// Execute corre una herramienta por su nombre.
func (w *Workspace) Execute(name string, args map[string]any) (string, error) {
	switch name {
	case "list_dir":
		return w.listDir(args)
	case "read_file":
		return w.readFile(args)
	case "write_file":
		return w.writeFile(args)
	case "mkdir":
		return w.mkdir(args)
	case "run_command":
		return w.runCommand(args)
	default:
		return "", fmt.Errorf("herramienta desconocida: %s", name)
	}
}

func strArg(args map[string]any, key string) string {
	if v, ok := args[key].(string); ok {
		return v
	}
	return ""
}

func (w *Workspace) listDir(args map[string]any) (string, error) {
	rel := strArg(args, "path")
	if rel == "" {
		rel = "."
	}
	full, err := w.safePath(rel)
	if err != nil {
		return "", err
	}
	entries, err := os.ReadDir(full)
	if err != nil {
		return "", err
	}
	var b strings.Builder
	for _, e := range entries {
		marker := ""
		if e.IsDir() {
			marker = "/"
		}
		fmt.Fprintf(&b, "%s%s\n", e.Name(), marker)
	}
	if b.Len() == 0 {
		return "(carpeta vacía)", nil
	}
	return strings.TrimRight(b.String(), "\n"), nil
}

func (w *Workspace) readFile(args map[string]any) (string, error) {
	full, err := w.safePath(strArg(args, "path"))
	if err != nil {
		return "", err
	}
	f, err := openNoFollow(full, os.O_RDONLY, 0)
	if err != nil {
		return "", err
	}
	defer f.Close()
	info, err := f.Stat()
	if err != nil {
		return "", err
	}
	if info.IsDir() {
		return "", fmt.Errorf("es una carpeta, no un archivo")
	}
	if info.Size() > 512*1024 {
		return "", fmt.Errorf("archivo demasiado grande (%d bytes)", info.Size())
	}
	data, err := io.ReadAll(io.LimitReader(f, 512*1024+1))
	if err != nil {
		return "", err
	}
	if len(data) > 512*1024 {
		return "", fmt.Errorf("archivo demasiado grande")
	}
	return string(data), nil
}

func (w *Workspace) writeFile(args map[string]any) (string, error) {
	full, err := w.safePath(strArg(args, "path"))
	if err != nil {
		return "", err
	}
	content := strArg(args, "content")
	if err := os.MkdirAll(filepath.Dir(full), 0o755); err != nil {
		return "", err
	}
	// Revalidar tras crear el directorio: un enlace simbólico pudo aparecer
	// como padre. openNoFollow evita seguir un enlace en el último componente.
	realFull, err := evalSymlinksAllowMissing(full)
	if err != nil || !withinRoot(w.rootReal, realFull) {
		return "", fmt.Errorf("la ruta sale de la carpeta de trabajo")
	}
	f, err := openNoFollow(full, os.O_WRONLY|os.O_CREATE|os.O_TRUNC, 0o644)
	if err != nil {
		return "", err
	}
	_, werr := f.WriteString(content)
	cerr := f.Close()
	if werr != nil {
		return "", werr
	}
	if cerr != nil {
		return "", cerr
	}
	return fmt.Sprintf("Escrito %d caracteres en %s", len(content), strArg(args, "path")), nil
}

func (w *Workspace) mkdir(args map[string]any) (string, error) {
	full, err := w.safePath(strArg(args, "path"))
	if err != nil {
		return "", err
	}
	if err := os.MkdirAll(full, 0o755); err != nil {
		return "", err
	}
	return "Carpeta creada: " + strArg(args, "path"), nil
}
