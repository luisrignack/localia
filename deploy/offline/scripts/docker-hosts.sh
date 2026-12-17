#!/usr/bin/env bash
set -euo pipefail

# Prepara la resolución del directorio LDAP dentro del contenedor usando las
# entradas de /etc/hosts de la VM.
#
# Docker NO hereda /etc/hosts en los contenedores: si en la VM resuelves el LDS
# solo con una línea como
#
#   10.1.2.3 lds.etecsa.cu
#
# la aplicación no lo encontrará. Este script genera
# docker-compose.override.yml (que Docker Compose lee y fusiona solo) con la
# entrada extra_hosts correspondiente.
#
# Uso:
#   ./scripts/docker-hosts.sh [localia.env] [docker-compose.override.yml]
#
# Variables:
#   LDAP_HOST_IP  Si está definida en localia.env, se usa esa IP y no se
#                 consulta /etc/hosts. Útil si el DNS interno aún no existe.
#   HOSTS_FILE    Archivo de hosts a consultar (por defecto /etc/hosts).
#
# Después de cambiar /etc/hosts, vuelve a ejecutar el script y aplica el
# cambio con: docker compose up -d

ENV_FILE="${1:-localia.env}"
OUT_FILE="${2:-docker-compose.override.yml}"
HOSTS_FILE="${HOSTS_FILE:-/etc/hosts}"
MARKER='# Generado por docker-hosts.sh'

[[ -f "$ENV_FILE" ]] || { echo "ERROR: no existe $ENV_FILE" >&2; exit 1; }

# Lee una clave KEY=valor sin ejecutar el archivo (APP_NAME=IA Local no es
# válido para source).
read_value() {
  local key="$1" line
  line=$(grep -E "^[[:space:]]*${key}=" "$ENV_FILE" | tail -n 1 || true)
  [[ -n "$line" ]] || return 0
  printf '%s' "${line#*=}" | sed -E 's/[[:space:]]+$//'
}

is_ip() {
  [[ "$1" =~ ^[0-9]{1,3}(\.[0-9]{1,3}){3}$ ]]
}

ldap_url=$(read_value LDAP_URL)
host=''
if [[ -n "$ldap_url" ]]; then
  host="${ldap_url#*://}"
  host="${host%%/*}"
  host="${host%%:*}"
fi

if [[ -z "$host" ]]; then
  echo "    Sin LDAP_URL en $ENV_FILE: no hay que resolver ningún nombre."
  exit 0
fi

if is_ip "$host"; then
  case "$host" in
    127.*|::1)
      echo "Aviso: LDAP_URL apunta a $host, que dentro del contenedor es el"
      echo "       propio contenedor. Cambia LDAP_URL por el nombre del LDS"
      echo "       (con LDAP_HOST_IP) o por su IP real."
      ;;
    *)
      echo "    LDAP_URL ya usa la IP $host: no hace falta /etc/hosts."
      ;;
  esac
  exit 0
fi

ip=$(read_value LDAP_HOST_IP)
source_desc="LDAP_HOST_IP de $ENV_FILE"
if [[ -z "$ip" ]]; then
  source_desc="$HOSTS_FILE"
  if [[ -r "$HOSTS_FILE" ]]; then
    ip=$(awk -v h="$host" '
      /^[[:space:]]*#/ { next }
      { for (i = 2; i <= NF; i++) if ($i == h) { print $1; exit } }
    ' "$HOSTS_FILE")
  fi
fi

if [[ -z "$ip" ]]; then
  # Sin resolución no se deja un override viejo que apunte a una IP obsoleta.
  if [[ -f "$OUT_FILE" ]] && head -n 1 "$OUT_FILE" | grep -qF "$MARKER"; then
    rm -f "$OUT_FILE"
    echo "    Se eliminó $OUT_FILE (ya no hay entrada para $host)"
  fi
  echo "Aviso: '$host' no está en $HOSTS_FILE."
  echo "       Si el DNS de la VM no lo resuelve, añade 'IP $host' a /etc/hosts"
  echo "       y vuelve a ejecutar este script, o define LDAP_HOST_IP=<IP> en"
  echo "       $ENV_FILE. Mientras tanto, el login LDAP fallará por DNS."
  exit 0
fi

# Dentro del contenedor, 127.0.0.1 es el propio contenedor: si el LDS corre en
# la VM, hay que apuntar al gateway del host.
resolved="$ip"
case "$ip" in
  127.0.0.1|::1) resolved="host-gateway" ;;
esac

if [[ -f "$OUT_FILE" ]] && ! head -n 1 "$OUT_FILE" | grep -qF "$MARKER"; then
  echo "ERROR: $OUT_FILE existe y no lo generó este script." >&2
  echo "       Añade a mano la entrada '$host:$resolved' o muévelo aparte." >&2
  exit 1
fi

cat > "$OUT_FILE" <<EOF
$MARKER
# Resuelve $host dentro del contenedor con datos de $source_desc.
# Docker no hereda /etc/hosts de la VM. Regenerar tras cambiar /etc/hosts:
#   ./scripts/docker-hosts.sh
# Para volver a la resolución normal (DNS), borra este archivo y ejecuta
#   docker compose up -d
services:
  localia:
    extra_hosts:
      - "$host:$resolved"
EOF

echo "    $host -> $resolved ($source_desc) en $OUT_FILE"
