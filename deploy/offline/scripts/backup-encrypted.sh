#!/usr/bin/env bash
set -euo pipefail

# Copia cifrada AES-256-GCM del volumen de datos usando la imagen localia.
# Ejecútalo en la VM (o máquina con Docker) desde el paquete offline:
#
#   sudo BACKUP_KEY_FILE=/etc/localia/backup.key ./scripts/backup-encrypted.sh
#
# Genera la clave una sola vez (32 bytes, permisos 600) y guárdala fuera de
# la VM:
#   docker run --rm -v /etc/localia:/keys localia:2.0.0 \
#     node server/backup.ts init-key --out /keys/backup.key

BUNDLE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$BUNDLE"

if [[ -f bundle.conf ]]; then
  # shellcheck disable=SC1091
  source ./bundle.conf
fi

IMAGE="${LOCALIA_IMAGE:-localia:${LOCALIA_VERSION:-2.0.0}}"
KEY_FILE="${BACKUP_KEY_FILE:-/etc/localia/backup.key}"
OUT_DIR="${BACKUP_OUT_DIR:-$BUNDLE/backups}"

# Mismo criterio que docker-compose.yml y install.sh: por defecto volumen
# Docker localia-data; si LOCALIA_DATA_DIR es una ruta absoluta, bind mount.
DATA_TARGET="${LOCALIA_DATA_DIR:-}"
if [[ -z "$DATA_TARGET" && -f .env ]]; then
  DATA_TARGET="$(grep -E '^LOCALIA_DATA_DIR=' .env | tail -n 1 | cut -d= -f2- || true)"
fi
DATA_TARGET="${DATA_TARGET:-localia-data}"

[[ -f "$KEY_FILE" ]] || {
  echo "ERROR: no existe la clave de backup: $KEY_FILE" >&2
  echo "Crea una con: docker run --rm --user root -v /etc/localia:/keys $IMAGE node server/backup.ts init-key --out /keys/backup.key" >&2
  exit 1
}
chmod 600 "$KEY_FILE"
mkdir -p "$OUT_DIR"
chmod 700 "$OUT_DIR"

STAMP="$(date +%Y%m%d-%H%M%S)"
OUT_NAME="localia-$STAMP.lbackup"

docker run --rm --user root \
  -v "$DATA_TARGET:/data" \
  -v "$OUT_DIR:/backups" \
  -v "$KEY_FILE:/run/backup.key:ro" \
  --entrypoint node "$IMAGE" \
  server/backup.ts backup --data-dir /data --out "/backups/$OUT_NAME" --key-file /run/backup.key

chmod 600 "$OUT_DIR/$OUT_NAME"
echo "Copia disponible en $OUT_DIR/$OUT_NAME"
