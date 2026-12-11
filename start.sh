#!/usr/bin/env bash
# Localia — sirve la interfaz y comprueba que Ollama esté activo.
set -euo pipefail
cd "$(dirname "$0")"

PORT="${PORT:-5173}"
URL="http://127.0.0.1:${PORT}"

if ! curl -s --max-time 2 http://127.0.0.1:11434/api/version >/dev/null; then
  echo "⚠  Ollama no responde en 127.0.0.1:11434."
  echo "   Arráncalo en otra terminal con:  ollama serve"
  echo
fi

echo "→ Localia en ${URL}"
echo "  (Ctrl+C para detener)"
echo

exec python3 -m http.server "$PORT" --bind 127.0.0.1
