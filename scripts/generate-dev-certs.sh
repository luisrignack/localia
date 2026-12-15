#!/usr/bin/env bash
set -euo pipefail

# Genera una CA local y un certificado para servir IA Local por HTTPS en
# desarrollo. No sirve para producción: usa la CA interna del kit offline o un
# certificado de una autoridad real.
#
# Uso:
#   ./scripts/generate-dev-certs.sh [--force]
#
# Salida en certs/:
#   dev-ca.crt  -> impórtalo como CA de confianza para evitar el aviso
#   dev-ca.key  -> clave de la CA local (no compartir)
#   dev.crt     -> certificado del servidor (localhost, 127.0.0.1, ::1...)
#   dev.key     -> clave privada del servidor

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
CERT_DIR="${CERT_DIR:-$ROOT/certs}"
FORCE=0

for arg in "$@"; do
  case "$arg" in
    --force) FORCE=1 ;;
    -h|--help)
      echo "Uso: ./scripts/generate-dev-certs.sh [--force]"
      exit 0
      ;;
    *)
      echo "Opción desconocida: $arg" >&2
      exit 1
      ;;
  esac
done

command -v openssl >/dev/null || {
  echo "ERROR: se necesita openssl para generar los certificados." >&2
  exit 1
}

mkdir -p "$CERT_DIR"
chmod 700 "$CERT_DIR"
cd "$CERT_DIR"

if [[ -f dev.crt && -f dev.key && -f dev-ca.crt && "$FORCE" -ne 1 ]]; then
  echo "Certificados de desarrollo ya presentes en $CERT_DIR"
  echo "Usa --force para regenerar el certificado del servidor."
  exit 0
fi

SAN="DNS:localhost,IP:127.0.0.1,IP:::1"

SHORT_HOST="$(hostname -s 2>/dev/null || true)"
if [[ -n "$SHORT_HOST" && "$SHORT_HOST" != "localhost" ]]; then
  SAN="$SAN,DNS:$SHORT_HOST"
fi

LAN_IP="$(hostname -I 2>/dev/null | tr ' ' '\n' | grep -vE '^(127\.|::|$)' | head -n1 || true)"
if [[ -n "$LAN_IP" ]]; then
  SAN="$SAN,IP:$LAN_IP"
fi

if [[ ! -f dev-ca.key || ! -f dev-ca.crt ]]; then
  echo "Generando CA local..."
  openssl req -x509 -newkey rsa:2048 -nodes -sha256 -days 3650 \
    -keyout dev-ca.key -out dev-ca.crt \
    -subj "/CN=IA Local - CA de desarrollo" \
    -addext "basicConstraints=critical,CA:TRUE" \
    -addext "keyUsage=critical,keyCertSign,cRLSign" >/dev/null 2>&1
  chmod 600 dev-ca.key
else
  echo "Reutilizando la CA local existente: $CERT_DIR/dev-ca.crt"
fi

echo "Generando certificado para: $SAN"
openssl genrsa -out dev.key 2048 >/dev/null 2>&1

openssl req -new -key dev.key -out dev.csr -subj "/CN=localhost" >/dev/null

cat > dev.ext <<EOF
basicConstraints=critical,CA:FALSE
keyUsage=critical,digitalSignature,keyEncipherment
extendedKeyUsage=serverAuth
subjectAltName=$SAN
EOF

openssl x509 -req -in dev.csr -CA dev-ca.crt -CAkey dev-ca.key -CAcreateserial \
  -out dev.crt -days 825 -sha256 -extfile dev.ext >/dev/null 2>&1

rm -f dev.csr dev.ext dev-ca.srl
chmod 644 dev.crt dev-ca.crt
chmod 600 dev.key dev-ca.key

echo
echo "Certificado emitido:"
openssl x509 -in dev.crt -noout -subject -issuer -dates -ext subjectAltName
echo
echo "CA para confiar en el navegador: $CERT_DIR/dev-ca.crt"
echo "Certificado del servidor:        $CERT_DIR/dev.crt"
echo "Clave privada (no compartir):    $CERT_DIR/dev.key"
