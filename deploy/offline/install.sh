#!/usr/bin/env bash
set -euo pipefail

# Instala IA Local en una VM SIN Internet a partir del paquete generado por
# prepare-bundle.sh. Se ejecuta desde el directorio del paquete:
#
#   sudo ./install.sh
#
# Requisitos en la VM: Docker Engine + Docker Compose v2 (o el plugin compose),
# tar, sha256sum y, si el paquete usa zstd, el binario zstd.

BUNDLE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$BUNDLE"

FORCE=0
SKIP_DATA=0
SKIP_MODELS=0

usage() {
  cat <<'EOF'
Uso: sudo ./install.sh [opciones]

Opciones:
  --force        Restaura datos/modelos aunque los volúmenes ya tengan contenido
  --skip-data    No restaura la base de datos ni los documentos
  --skip-models  No restaura los modelos de Ollama
  -h, --help     Muestra esta ayuda
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --force) FORCE=1; shift ;;
    --skip-data) SKIP_DATA=1; shift ;;
    --skip-models) SKIP_MODELS=1; shift ;;
    -h|--help) usage; exit 0 ;;
    *) echo "Opción desconocida: $1" >&2; usage >&2; exit 1 ;;
  esac
done

die() { echo "ERROR: $*" >&2; exit 1; }

[[ -f bundle.conf ]] || die "no se encuentra bundle.conf; ejecuta el script desde el paquete"
[[ -f SHA256SUMS ]] || die "no se encuentra SHA256SUMS"

command -v docker >/dev/null || die "Docker no está instalado en esta VM"
docker info >/dev/null 2>&1 || die "sin permiso para usar Docker. Ejecuta con sudo: sudo ./install.sh"
docker compose version >/dev/null 2>&1 || die "se necesita Docker Compose v2 (docker compose)"
command -v sha256sum >/dev/null || die "se necesita sha256sum"
command -v tar >/dev/null || die "se necesita tar"

# shellcheck disable=SC1091
source ./bundle.conf
HTTP_PORT="${HTTP_PORT:-80}"
HTTPS_PORT="${HTTPS_PORT:-443}"
if ! [[ "$HTTP_PORT" =~ ^[0-9]+$ ]] || (( 10#$HTTP_PORT < 1 || 10#$HTTP_PORT > 65535 )); then
  die "HTTP_PORT no es válido en bundle.conf: $HTTP_PORT"
fi
if ! [[ "$HTTPS_PORT" =~ ^[0-9]+$ ]] || (( 10#$HTTPS_PORT < 1 || 10#$HTTPS_PORT > 65535 )); then
  die "HTTPS_PORT no es válido en bundle.conf: $HTTPS_PORT"
fi
if [[ "$HTTPS_PORT" == "443" ]]; then
  HTTPS_PORT_SUFFIX=""
  HTTPS_URL="https://$DOMAIN"
else
  HTTPS_PORT_SUFFIX=":$HTTPS_PORT"
  HTTPS_URL="https://$DOMAIN:$HTTPS_PORT"
fi

# Actualiza una clave en un archivo KEY=valor sin duplicarla.
set_env() {
  local file="$1" key="$2" value="$3"
  if grep -q "^${key}=" "$file"; then
    sed -i "s|^${key}=.*|${key}=${value}|" "$file"
  else
    printf '%s=%s\n' "$key" "$value" >> "$file"
  fi
}

if [[ "$IMAGES_FILE" == *.zst ]] && ! command -v zstd >/dev/null; then
  die "el paquete usa zstd ($IMAGES_FILE). Copia el binario zstd a la VM o regenera el paquete sin zstd"
fi

echo
echo "==> 1/6 Verificando la integridad del paquete"
sha256sum -c SHA256SUMS

echo
echo "==> 2/6 Cargando imágenes Docker"
case "$IMAGES_FILE" in
  *.zst) zstd -d -c "$IMAGES_FILE" | docker load ;;
  *) docker load -i "$IMAGES_FILE" ;;
esac
docker image inspect "$LOCALIA_IMAGE" >/dev/null
docker image inspect "$OLLAMA_IMAGE" >/dev/null
docker image inspect "$NGINX_IMAGE" >/dev/null

echo
echo "==> 3/6 Preparando la configuración"
if [[ ! -f localia.env ]]; then
  cp localia.env.example localia.env
fi
chmod 600 localia.env
chmod 600 certs/tls.key

# Valores que docker compose pasa a la plantilla de Nginx. Se reescriben en
# cada instalación para que el redirect y el server_name sigan al bundle.conf.
set_env .env SERVER_NAME "$DOMAIN"
set_env .env HTTPS_PORT_SUFFIX "$HTTPS_PORT_SUFFIX"
set_env .env HTTP_PORT "$HTTP_PORT"
set_env .env HTTPS_PORT "$HTTPS_PORT"

echo
echo "==> 4/6 Restaurando volúmenes"
docker volume create localia-data >/dev/null
docker volume create ollama-data >/dev/null

if [[ "$SKIP_DATA" -ne 1 ]]; then
  if docker run --rm -v localia-data:/data --entrypoint sh "$LOCALIA_IMAGE" \
      -c 'test -f /data/localia.db' >/dev/null 2>&1 && [[ "$FORCE" -ne 1 ]]; then
    die "el volumen localia-data ya contiene una base de datos. Usa --force para sobrescribirla o --skip-data para conservarla"
  fi
  if tar -tf localia-data.tar | grep -q .; then
    docker run --rm --user root \
      -v localia-data:/data -v "$BUNDLE":/backup \
      --entrypoint sh "$LOCALIA_IMAGE" \
      -c 'cd /data && tar -xf /backup/localia-data.tar && chown -R node:node /data'
  else
    echo "    El paquete no contiene datos; se conserva el volumen vacío"
  fi
fi

if [[ "$SKIP_MODELS" -ne 1 ]]; then
  if docker run --rm -v ollama-data:/data --entrypoint sh "$OLLAMA_IMAGE" \
      -c 'test -d /data/models' >/dev/null 2>&1 && [[ "$FORCE" -ne 1 ]]; then
    die "el volumen ollama-data ya contiene modelos. Usa --force para sobrescribirlos o --skip-models para conservarlos"
  fi
  docker run --rm \
    -v ollama-data:/data -v "$BUNDLE":/backup \
    --entrypoint sh "$OLLAMA_IMAGE" \
    -c 'cd /data && tar -xf /backup/ollama-models.tar && chown -R root:root /data'
fi

echo
echo "==> 5/6 Arrancando los servicios"
docker compose up -d
docker compose ps

echo
echo "==> 6/6 Esperando a que la aplicación responda"
HEALTH_URL="$HTTPS_URL/api/health"
READY=0
if command -v curl >/dev/null; then
  for _ in $(seq 1 60); do
    if curl -fsSk --resolve "$DOMAIN:$HTTPS_PORT:127.0.0.1" "$HEALTH_URL" >/dev/null 2>&1; then
      READY=1
      break
    fi
    sleep 2
  done
  if [[ "$READY" -eq 1 ]]; then
    echo "    Aplicación disponible en $HTTPS_URL"
  else
    echo "    Aún no responde. Revisa: docker compose logs --tail=100 localia nginx ollama"
  fi
else
  echo "    curl no está instalado; no se pudo comprobar la salud automáticamente."
  echo "    Comprueba a mano: https://$DOMAIN$HTTPS_PORT_SUFFIX/api/health"
fi

echo
echo "Instalación terminada."
echo
echo "  URL:        $HTTPS_URL"
echo "  Datos:      volumen Docker localia-data"
echo "  Modelos:    volumen Docker ollama-data"
echo "  CA para clientes: $BUNDLE/certs/ca.crt"
echo
echo "Distribuye certs/ca.crt a los navegadores de los usuarios para que no"
echo "aparezca el aviso de certificado. Después comprueba que puedes iniciar"
echo "sesión con un usuario existente."
