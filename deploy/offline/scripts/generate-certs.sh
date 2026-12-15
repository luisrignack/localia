#!/usr/bin/env bash
set -euo pipefail

# Genera una CA interna y un certificado de servidor con SAN para IA Local.
#
# Uso:
#   ./scripts/generate-certs.sh <nombre-dns-o-ip> [san-extra...]
#
# Ejemplos:
#   ./scripts/generate-certs.sh ia.etecsa.cu 10.0.0.50
#   ./scripts/generate-certs.sh 10.0.0.50
#
# Salida por defecto: deploy/offline/certs/
#   ca.crt    -> instalar como CA de confianza en los clientes
#   ca.key    -> NO copiar a la VM; guardarla offline
#   tls.crt   -> certificado del servidor
#   tls.key   -> clave privada del servidor

usage() {
  cat <<'EOF'
Uso: generate-certs.sh <nombre-dns-o-ip> [san-extra...]

Genera (o reutiliza) una CA interna y emite un certificado de servidor.
Los nombres/IP adicionales se añaden como subjectAltName.

Variables:
  CERT_DIR   Directorio de salida (por defecto: deploy/offline/certs)
EOF
}

if [[ $# -lt 1 ]]; then
  usage
  exit 1
fi

HOST="$1"
shift

command -v openssl >/dev/null || { echo "ERROR: se necesita OpenSSL" >&2; exit 1; }

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CERT_DIR="${CERT_DIR:-$SCRIPT_DIR/../certs}"
mkdir -p "$CERT_DIR"
chmod 700 "$CERT_DIR"
cd "$CERT_DIR"

is_ip() {
  [[ "$1" =~ ^[0-9]{1,3}(\.[0-9]{1,3}){3}$ ]]
}

SAN=""
add_san() {
  local value="$1"
  if is_ip "$value"; then
    SAN="${SAN:+$SAN,}IP:$value"
  else
    SAN="${SAN:+$SAN,}DNS:$value"
  fi
}

add_san "$HOST"
for extra in "$@"; do
  add_san "$extra"
done

if [[ ! -f ca.key || ! -f ca.crt ]]; then
  echo "Generando CA interna..."
  openssl req -x509 -newkey rsa:4096 -nodes -sha256 -days 3650 \
    -keyout ca.key -out ca.crt \
    -subj "/CN=ETECSA IA Local - CA interna" \
    -addext "basicConstraints=critical,CA:TRUE" \
    -addext "keyUsage=critical,keyCertSign,cRLSign" >/dev/null 2>&1
  chmod 600 ca.key
else
  echo "Reutilizando CA existente: $CERT_DIR/ca.crt"
fi

echo "Generando certificado para: $SAN"
openssl genrsa -out tls.key 2048 >/dev/null 2>&1
chmod 600 tls.key

openssl req -new -key tls.key -out tls.csr -subj "/CN=$HOST" >/dev/null

cat > tls.ext <<EOF
basicConstraints=critical,CA:FALSE
keyUsage=critical,digitalSignature,keyEncipherment
extendedKeyUsage=serverAuth
subjectAltName=$SAN
EOF

openssl x509 -req -in tls.csr -CA ca.crt -CAkey ca.key -CAcreateserial \
  -out tls.crt -days 825 -sha256 -extfile tls.ext >/dev/null 2>&1

rm -f tls.csr tls.ext ca.srl
chmod 644 tls.crt ca.crt
chmod 600 tls.key ca.key

echo
echo "Certificado emitido:"
openssl x509 -in tls.crt -noout -subject -issuer -dates -ext subjectAltName
echo
echo "CA para distribuir a los clientes: $CERT_DIR/ca.crt"
echo "Certificado del servidor:          $CERT_DIR/tls.crt"
echo "Clave privada (no compartir):      $CERT_DIR/tls.key"
echo
echo "Recuerda: guarda ca.key fuera de la VM y no la incluyas en el paquete."
