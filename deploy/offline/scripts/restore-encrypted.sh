#!/usr/bin/env bash
set -euo pipefail

# Restaura una copia cifrada (.lbackup) sobre el volumen o bind mount de
# datos del paquete. Detén antes la aplicación:
#
#   docker compose stop localia
#   sudo BACKUP_KEY_FILE=/etc/localia/backup.key ./scripts/restore-encrypted.sh backups/localia-....lbackup
#
# Sobrescribe los archivos presentes en la copia y elimina los WAL/SHM
# antiguos de SQLite. Conserva los archivos que no estén en la copia.

BUNDLE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$BUNDLE"

if [[ -f bundle.conf ]]; then
  # shellcheck disable=SC1091
  source ./bundle.conf
fi

IMAGE="${LOCALIA_IMAGE:-localia:${LOCALIA_VERSION:-2.0.0}}"
KEY_FILE="${BACKUP_KEY_FILE:-/etc/localia/backup.key}"
INPUT="${1:-${BACKUP_FILE:-}}"

die() { echo "ERROR: $*" >&2; exit 1; }

[[ -n "$INPUT" ]] || die "Uso: restore-encrypted.sh <archivo.lbackup> (o BACKUP_FILE=...)"
[[ "$INPUT" != --* ]] || die "Uso: restore-encrypted.sh <archivo.lbackup>"
[[ -f "$INPUT" ]] || die "no existe la copia: $INPUT"
[[ -f "$KEY_FILE" ]] || die "no existe la clave de backup: $KEY_FILE"
INPUT="$(cd "$(dirname "$INPUT")" && pwd)/$(basename "$INPUT")"

DATA_TARGET="${LOCALIA_DATA_DIR:-}"
if [[ -z "$DATA_TARGET" && -f .env ]]; then
  DATA_TARGET="$(grep -E '^LOCALIA_DATA_DIR=' .env | tail -n 1 | cut -d= -f2- || true)"
fi
DATA_TARGET="${DATA_TARGET:-localia-data}"
if [[ "$DATA_TARGET" = /* ]]; then
  mkdir -p "$DATA_TARGET"
else
  docker volume create localia-data >/dev/null 2>&1 || true
fi

if docker compose ps -q localia 2>/dev/null | grep -q .; then
  echo "Aviso: el contenedor localia está en marcha. Deténlo antes de restaurar: docker compose stop localia" >&2
  exit 1
fi

echo "==> Restaurando $INPUT en $DATA_TARGET"
docker run --rm --user root \
  -v "$DATA_TARGET:/data" \
  -v "$INPUT:/run/restore.lbackup:ro" \
  -v "$KEY_FILE:/run/backup.key:ro" \
  --entrypoint node "$IMAGE" \
  server/backup.ts restore --in /run/restore.lbackup --data-dir /data --key-file /run/backup.key --force

echo "Copia restaurada. Arranca con: docker compose up -d"
