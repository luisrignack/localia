#!/usr/bin/env bash
set -euo pipefail

# Prepara el paquete de despliegue sin Internet de IA Local.
#
# Se ejecuta en una máquina CON Internet y en la raíz del repositorio:
#
#   ./deploy/offline/scripts/prepare-bundle.sh \
#     --domain ia.etecsa.cu --ip 10.0.0.50
#
# Genera deploy/offline/bundle/ con:
#   - Imagen Docker de la app, Nginx y Ollama
#   - Modelos de Ollama exportados desde un volumen temporal
#   - Copia consistente de data/ (base de datos + documentos)
#   - Certificados de una CA interna
#   - docker-compose.yml, configuración de Nginx, variables de entorno
#   - install.sh para la VM y SHA256SUMS
#
# En la VM aislada solo hay que copiar el directorio y ejecutar install.sh.

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$SCRIPT_DIR/../../.." && pwd)"
cd "$ROOT"

VERSION="${VERSION:-$(node -p "require('./package.json').version" 2>/dev/null || echo 2.0.0)}"
DOMAIN="${DOMAIN:-localia.lan}"
OUT="${OUT:-$ROOT/deploy/offline/bundle}"
NGINX_IMAGE="${NGINX_IMAGE:-nginx:1.27-alpine@sha256:65645c7bb6a0661892a8b03b89d0743208a18dd2f3f17a54ef4b76fb8e2f2a10}"
OLLAMA_IMAGE="${OLLAMA_IMAGE:-ollama/ollama:0.40.25-dory2}"
MODELS_VOLUME="${MODELS_VOLUME:-}"
MINICO_GGUF="${MINICO_GGUF:-}"
QWEN_GGUF="${QWEN_GGUF:-}"
NEMOTRON_GGUF="${NEMOTRON_GGUF:-}"
HTTP_PORT="${HTTP_PORT:-80}"
HTTPS_PORT="${HTTPS_PORT:-443}"
FORCE=0
KEEP_MODELS=0
IPS=()
DEFAULT_MODELS=(gemma4:e4b-it-qat gemma4:e2b-it-qat gemma4:12b-it-qat minico-m2:1.7b-q8_0 qwen2.5-coder:3b-instruct-q5_0 nemotron-dory2:4b-abliterated-q4_k_m)
MODELS=("${DEFAULT_MODELS[@]}")

usage() {
  cat <<'EOF'
Uso: prepare-bundle.sh [opciones]

Opciones:
  --domain NOMBRE    Nombre DNS del certificado y de Nginx (defecto: localia.lan)
  --ip IP            IP adicional del certificado (repetible)
  --version X.Y.Z    Etiqueta de la imagen de la app (defecto: package.json)
  --model NOMBRE     Modelo de Ollama a exportar (repetible; por defecto gemma4 e4b/e2b/12b, minico-m2, qwen2.5-coder y nemotron-dory2)
  --models-volume V  Reutiliza un volumen Docker de Ollama ya descargado
  --minico-gguf RUTA GGUF de Minico M2 para importarlo en un volumen temporal
  --qwen-gguf RUTA   GGUF de Qwen2.5 Coder 3B Q5_0 para importarlo en un volumen temporal
  --nemotron-gguf RUTA GGUF de Nemotron Dory2.0 4B para importarlo en un volumen temporal
  --keep-models      Reutiliza $OUT/ollama-models.tar si ya existe (no vuelve a exportar)
  --http-port N      Puerto HTTP publicado en la VM (defecto: 80)
  --https-port N     Puerto HTTPS publicado en la VM (defecto: 443; usa 8443 si está ocupado)
  --output DIR       Directorio del paquete (defecto: deploy/offline/bundle)
  --force            Sobrescribe un paquete existente (conserva la CA generada)
  -h, --help         Muestra esta ayuda

Variables equivalentes: VERSION, DOMAIN, OUT, NGINX_IMAGE, OLLAMA_IMAGE,
MODELS_VOLUME, MINICO_GGUF, QWEN_GGUF, NEMOTRON_GGUF, HTTP_PORT, HTTPS_PORT.
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --domain) DOMAIN="$2"; shift 2 ;;
    --ip) IPS+=("$2"); shift 2 ;;
    --version) VERSION="$2"; shift 2 ;;
    --model) if [[ "${MODELS[*]}" == "${DEFAULT_MODELS[*]}" ]]; then MODELS=(); fi; MODELS+=("$2"); shift 2 ;;
    --models-volume) MODELS_VOLUME="$2"; shift 2 ;;
    --minico-gguf) MINICO_GGUF="$2"; shift 2 ;;
    --qwen-gguf) QWEN_GGUF="$2"; shift 2 ;;
    --nemotron-gguf) NEMOTRON_GGUF="$2"; shift 2 ;;
    --keep-models) KEEP_MODELS=1; shift ;;
    --http-port) HTTP_PORT="$2"; shift 2 ;;
    --https-port) HTTPS_PORT="$2"; shift 2 ;;
    --output) OUT="$2"; shift 2 ;;
    --force) FORCE=1; shift ;;
    -h|--help) usage; exit 0 ;;
    *) echo "Opción desconocida: $1" >&2; usage >&2; exit 1 ;;
  esac
done

IMAGE="localia:$VERSION"

die() { echo "ERROR: $*" >&2; exit 1; }

is_port() { [[ "$1" =~ ^[0-9]+$ ]] && (( 10#$1 >= 1 && 10#$1 <= 65535 )); }
is_port "$HTTP_PORT" || die "--http-port debe ser un puerto entre 1 y 65535"
is_port "$HTTPS_PORT" || die "--https-port debe ser un puerto entre 1 y 65535"
if [[ "$HTTP_PORT" == "$HTTPS_PORT" ]]; then
  die "HTTP_PORT y HTTPS_PORT no pueden ser el mismo puerto"
fi

# El redirect HTTP -> HTTPS de Nginx necesita el puerto público cuando no es 443.
if [[ "$HTTPS_PORT" == "443" ]]; then
  HTTPS_PORT_SUFFIX=""
else
  HTTPS_PORT_SUFFIX=":$HTTPS_PORT"
fi

command -v docker >/dev/null || die "se necesita Docker en esta máquina"
command -v openssl >/dev/null || die "se necesita OpenSSL para generar los certificados"
docker compose version >/dev/null 2>&1 || die "se necesita Docker Compose v2"
command -v node >/dev/null || die "se necesita Node.js 24 (para la copia consistente de SQLite)"
node -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 24 ? 0 : 1)' \
  || die "se necesita Node.js 24 o superior"

# Minico M2 se importa desde GGUF (no está en el catálogo de Ollama). Si no se
# indica ruta, se busca junto al repositorio.
if [[ -z "$MINICO_GGUF" ]]; then
  for candidate in "$ROOT/../Minico-M2-1.7B-Q8_0.gguf" "$ROOT/Minico-M2-1.7B-Q8_0.gguf"; do
    if [[ -f "$candidate" ]]; then
      MINICO_GGUF="$candidate"
      break
    fi
  done
fi

# Qwen2.5 Coder 3B Q5_0 también se importa desde un GGUF local (no está en el
# catálogo de Ollama con esta etiqueta). Si no se indica ruta, se busca junto
# al repositorio.
if [[ -z "$QWEN_GGUF" ]]; then
  for candidate in \
    "$ROOT/../qwen2.5-coder-3b-instruct-q5_0.0.gguf" \
    "$ROOT/qwen2.5-coder-3b-instruct-q5_0.0.gguf"; do
    if [[ -f "$candidate" ]]; then
      QWEN_GGUF="$candidate"
      break
    fi
  done
fi

# Nemotron Dory2.0 4B se importa desde GGUF local. Si no se indica ruta, se
# busca junto al repositorio.
if [[ -z "$NEMOTRON_GGUF" ]]; then
  for candidate in \
    "$ROOT/../NVIDIA-Nemotron-Labs-Dory2.0-4B-abliterated-Q4_K_M.0.gguf" \
    "$ROOT/NVIDIA-Nemotron-Labs-Dory2.0-4B-abliterated-Q4_K_M.0.gguf"; do
    if [[ -f "$candidate" ]]; then
      NEMOTRON_GGUF="$candidate"
      break
    fi
  done
fi

uses_minico=0
uses_qwen=0
uses_nemotron=0
for model in "${MODELS[@]}"; do
  [[ "$model" == "minico-m2:1.7b-q8_0" ]] && uses_minico=1
  [[ "$model" == "qwen2.5-coder:3b-instruct-q5_0" ]] && uses_qwen=1
  [[ "$model" == "nemotron-dory2:4b-abliterated-q4_k_m" ]] && uses_nemotron=1
done
if [[ "$uses_minico" -eq 1 && "$KEEP_MODELS" -ne 1 && -z "$MODELS_VOLUME" ]]; then
  if [[ -z "$MINICO_GGUF" || ! -f "$MINICO_GGUF" ]]; then
    die "minico-m2:1.7b-q8_0 no está en el catálogo de Ollama. Usa --models-volume rag_ollama_data, --keep-models o --minico-gguf /ruta/Minico-M2-1.7B-Q8_0.gguf"
  fi
fi
if [[ "$uses_qwen" -eq 1 && "$KEEP_MODELS" -ne 1 && -z "$MODELS_VOLUME" ]]; then
  if [[ -z "$QWEN_GGUF" || ! -f "$QWEN_GGUF" ]]; then
    die "qwen2.5-coder:3b-instruct-q5_0 no está en el catálogo de Ollama. Usa --models-volume rag_ollama_data, --keep-models o --qwen-gguf /ruta/qwen2.5-coder-3b-instruct-q5_0.0.gguf"
  fi
fi
if [[ "$uses_nemotron" -eq 1 && "$KEEP_MODELS" -ne 1 && -z "$MODELS_VOLUME" ]]; then
  if [[ -z "$NEMOTRON_GGUF" || ! -f "$NEMOTRON_GGUF" ]]; then
    die "nemotron-dory2:4b-abliterated-q4_k_m no está en el catálogo de Ollama. Usa --models-volume rag_ollama_data, --keep-models o --nemotron-gguf /ruta/NVIDIA-Nemotron-Labs-Dory2.0-4B-abliterated-Q4_K_M.0.gguf"
  fi
fi

if [[ -d "$OUT" ]] && [[ -n "$(find "$OUT" -mindepth 1 -maxdepth 1 -print -quit 2>/dev/null)" ]] && [[ "$FORCE" -ne 1 ]]; then
  die "$OUT ya existe y no está vacío. Usa --force para sobrescribirlo."
fi

mkdir -p "$OUT/nginx" "$OUT/scripts" "$OUT/certs" "$OUT/native"
chmod 755 "$OUT/certs"

# Sin reutilizar modelos hay que tener a la vez el volumen temporal de Ollama
# (~19,3 GB) y el tar final (~19,3 GB), más imágenes y build. Con
# --keep-models solo se reescriben imágenes, datos y configuración.
NEED_GB=55
[[ "$KEEP_MODELS" -eq 1 ]] && NEED_GB=5
AVAIL_KB=$(df -Pk "$OUT" | awk 'NR==2 {print $4}')
if [[ -n "$AVAIL_KB" && "$AVAIL_KB" -lt $((NEED_GB * 1024 * 1024)) ]]; then
  echo "Aviso: quedan $((AVAIL_KB / 1024 / 1024)) GB libres en $OUT;"
  echo "        se recomiendan unos $NEED_GB GB (paquete final ~25,5 GB)."
fi

echo
echo "==> 1/7 Construyendo la imagen de la aplicación ($IMAGE)"
docker build -t "$IMAGE" "$ROOT"

echo
echo "==> 2/7 Descargando imágenes auxiliares"
# En una máquina que ya usa la app (o con un mirror caído) las imágenes pueden
# estar locales: se evita una descarga innecesaria y un fallo del registry.
# Si la referencia lleva digest (repo@sha256:...), se descarga/verifica por
# digest y se etiqueta con repo:tag para que `docker save`/`docker load`
# conserven un nombre utilizable sin conexión.
ensure_image() {
  local ref="$1" var="$2" tag
  if [[ "$ref" == *@sha256:* ]]; then
    tag="${ref%%@*}"
    if docker image inspect "$ref" >/dev/null 2>&1; then
      echo "    $ref ya está local; se etiqueta como $tag"
    else
      docker pull "$ref"
    fi
    docker tag "$ref" "$tag"
    printf -v "$var" '%s' "$tag"
  elif docker image inspect "$ref" >/dev/null 2>&1; then
    echo "    $ref ya está local; no se descarga"
  else
    docker pull "$ref"
  fi
}
ensure_image "$NGINX_IMAGE" NGINX_IMAGE
if [[ "$OLLAMA_IMAGE" == *dory2* ]] && ! docker image inspect "$OLLAMA_IMAGE" >/dev/null 2>&1; then
  die "falta la imagen $OLLAMA_IMAGE (backend dory2 para Nemotron). Constrúyela con deploy/offline/scripts/build-ollama-dory2.sh"
fi
ensure_image "$OLLAMA_IMAGE" OLLAMA_IMAGE

echo
echo "==> 3/7 Exportando imágenes a $OUT"
if command -v zstd >/dev/null; then
  IMAGES_FILE="localia-images-$VERSION.tar.zst"
  docker save "$IMAGE" "$NGINX_IMAGE" "$OLLAMA_IMAGE" | zstd -T0 -3 -f -o "$OUT/$IMAGES_FILE"
else
  IMAGES_FILE="localia-images-$VERSION.tar"
  docker save "$IMAGE" "$NGINX_IMAGE" "$OLLAMA_IMAGE" -o "$OUT/$IMAGES_FILE"
fi

echo
echo "==> 4/7 Exportando modelos de Ollama"
EXPORT_VOLUME="localia-models-export-$$"
cleanup() {
  if [[ "${CREATED_VOLUME:-0}" -eq 1 ]]; then
    docker volume rm "$EXPORT_VOLUME" >/dev/null 2>&1 || true
  fi
  if [[ -n "${TMP_DATA:-}" ]]; then
    rm -rf "$TMP_DATA"
  fi
}
trap cleanup EXIT

if [[ "$KEEP_MODELS" -eq 1 ]]; then
  [[ -s "$OUT/ollama-models.tar" ]] \
    || die "--keep-models requiere que exista $OUT/ollama-models.tar"
  echo "    Reutilizando $OUT/ollama-models.tar (no se vuelve a exportar)"
else
  if [[ -n "$MODELS_VOLUME" ]]; then
    SOURCE_VOLUME="$MODELS_VOLUME"
    echo "    Reutilizando el volumen $SOURCE_VOLUME"
  else
    docker volume create "$EXPORT_VOLUME" >/dev/null
    CREATED_VOLUME=1
    for model in "${MODELS[@]}"; do
      if [[ "$model" == "minico-m2:1.7b-q8_0" ]]; then
        echo "    Importando $model desde $MINICO_GGUF..."
        docker run --rm -i \
          -v "$EXPORT_VOLUME:/root/.ollama" \
          -v "$MINICO_GGUF:/tmp/minico.gguf:ro" \
          "$OLLAMA_IMAGE" create "$model" -f - <<'EOF'
FROM /tmp/minico.gguf
PARAMETER temperature 0.6
PARAMETER top_p 0.95
PARAMETER min_p 0.05
PARAMETER repeat_penalty 1.0
EOF
      elif [[ "$model" == "qwen2.5-coder:3b-instruct-q5_0" ]]; then
        echo "    Importando $model desde $QWEN_GGUF..."
        docker run --rm -i \
          -v "$EXPORT_VOLUME:/root/.ollama" \
          -v "$QWEN_GGUF:/tmp/qwen.gguf:ro" \
          "$OLLAMA_IMAGE" create "$model" -f - <<'EOF'
FROM /tmp/qwen.gguf
PARAMETER num_ctx 8192
PARAMETER temperature 0.8
EOF
      elif [[ "$model" == "nemotron-dory2:4b-abliterated-q4_k_m" ]]; then
        echo "    Importando $model desde $NEMOTRON_GGUF..."
        docker run --rm -i \
          -v "$EXPORT_VOLUME:/root/.ollama" \
          -v "$NEMOTRON_GGUF:/tmp/dory.gguf:ro" \
          "$OLLAMA_IMAGE" create "$model" -f - <<'EOF'
FROM /tmp/dory.gguf
PARAMETER num_ctx 8192
PARAMETER temperature 0.6
EOF
      else
        echo "    Descargando $model..."
        docker run --rm -v "$EXPORT_VOLUME:/root/.ollama" "$OLLAMA_IMAGE" pull "$model"
      fi
    done
    SOURCE_VOLUME="$EXPORT_VOLUME"
  fi

  docker run --rm --entrypoint sh \
    -v "$SOURCE_VOLUME:/models:ro" -v "$OUT:/backup" "$OLLAMA_IMAGE" \
    -c 'tar -C /models -cf /backup/ollama-models.tar models'
fi

echo
echo "==> 5/7 Copiando los datos (copia consistente de SQLite)"
TMP_DATA="$(mktemp -d)"
if [[ -f "$ROOT/data/localia.db" ]]; then
  SRC_DB="$ROOT/data/localia.db" DEST_DB="$TMP_DATA/localia.db" node --input-type=commonjs <<'NODE'
const { DatabaseSync } = require('node:sqlite');
const db = new DatabaseSync(process.env.SRC_DB);
const dest = process.env.DEST_DB.replaceAll("'", "''");
db.exec(`VACUUM INTO '${dest}'`);
db.close();
NODE
  echo "    Base de datos copiada con VACUUM INTO (sin detener la instancia actual)"

  # El paquete no debe arrastrar cookies ni enlaces públicos de la máquina de
  # desarrollo: se limpian solo en la copia, nunca en la base original.
  DEST_DB="$TMP_DATA/localia.db" node --input-type=commonjs <<'NODE'
const { DatabaseSync } = require('node:sqlite');
const db = new DatabaseSync(process.env.DEST_DB);
const tables = new Set(
  db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((row) => row.name)
);
let sessions = 0;
let shares = 0;
if (tables.has('sessions')) {
  sessions = Number(db.prepare('DELETE FROM sessions').run().changes);
}
if (tables.has('conversations')) {
  const columns = new Set(
    db.prepare('PRAGMA table_info(conversations)').all().map((row) => row.name)
  );
  if (columns.has('share_token_hash')) {
    shares = Number(
      db
        .prepare(
          `UPDATE conversations
              SET share_token_hash = NULL, share_token = NULL, share_expires_at = NULL
            WHERE share_token_hash IS NOT NULL`
        )
        .run().changes
    );
  }
}
db.close();
console.log(`    Sesiones eliminadas: ${sessions} · enlaces públicos revocados: ${shares}`);
NODE
else
  echo "    Aviso: no existe data/localia.db; se enviará un paquete de datos vacío"
fi
if [[ -d "$ROOT/data/documents" ]]; then
  cp -a "$ROOT/data/documents" "$TMP_DATA/documents"
fi
tar -C "$TMP_DATA" -cf "$OUT/localia-data.tar" .

echo
echo "==> 6/7 Generando certificados y copiando la configuración"
CERT_ARGS=("$DOMAIN")
for ip in "${IPS[@]}"; do CERT_ARGS+=("$ip"); done
# La CA y su clave se conservan en deploy/offline/certs (ignorado por git).
# Al paquete solo se copian ca.crt, tls.crt y tls.key.
CERT_DIR="$ROOT/deploy/offline/certs" "$SCRIPT_DIR/generate-certs.sh" "${CERT_ARGS[@]}"
cp "$ROOT/deploy/offline/certs/ca.crt" "$ROOT/deploy/offline/certs/tls.crt" \
   "$ROOT/deploy/offline/certs/tls.key" "$OUT/certs/"

# CA del directorio LDAP(S). Node no usa el almacén de certificados de la VM:
# la cadena (CA-ETECSA + raíz cubana) debe viajar en el paquete y montarse en
# el contenedor. Se admiten las dos ubicaciones habituales.
for src in "$ROOT/deploy/offline/certs/ldap-ca.crt" "$ROOT/certs/ldap-ca.crt"; do
  if [[ -f "$src" ]]; then
    cp "$src" "$OUT/certs/ldap-ca.crt"
    chmod 644 "$OUT/certs/ldap-ca.crt"
    echo "    CA del LDAP incluida: $src"
    break
  fi
done

cp "$ROOT/deploy/offline/docker-compose.yml" "$OUT/"
# Si hay una configuración preparada (LDAP, Ollama, etc.) se envía esa; si no,
# la plantilla. localia.env queda fuera de SHA256SUMS por ser editable.
# La plantilla siempre va al paquete: install.sh la usa si falta localia.env.
cp "$ROOT/deploy/offline/localia.env.example" "$OUT/"
if [[ -f "$ROOT/deploy/offline/localia.env" ]]; then
  cp "$ROOT/deploy/offline/localia.env" "$OUT/"
fi
cp "$ROOT/deploy/offline/nginx/localia.conf.template" "$OUT/nginx/"
cp "$ROOT/deploy/offline/scripts/generate-certs.sh" "$OUT/scripts/"
cp "$ROOT/deploy/offline/scripts/docker-hosts.sh" "$OUT/scripts/"
cp "$ROOT/deploy/offline/scripts/setup-encrypted-data.sh" "$OUT/scripts/"
cp "$ROOT/deploy/offline/scripts/backup-encrypted.sh" "$OUT/scripts/"
cp "$ROOT/deploy/offline/scripts/restore-encrypted.sh" "$OUT/scripts/"
cp "$ROOT/deploy/offline/scripts/build-ollama-dory2.sh" "$OUT/scripts/"
cp "$ROOT/deploy/offline/install.sh" "$OUT/"
# Opción nativa sin Docker: unidad systemd y Nginx del sistema.
cp "$ROOT/deploy/localia.service" "$ROOT/deploy/nginx.conf.example" "$OUT/native/"
cp "$ROOT/deploy/offline/README.md" "$OUT/LEEME.md"
if [[ -f "$ROOT/deploy/offline/MODELOS-GEMMA4.md" ]]; then
  cp "$ROOT/deploy/offline/MODELOS-GEMMA4.md" "$OUT/"
fi
chmod +x "$OUT/install.sh" "$OUT/scripts/generate-certs.sh" "$OUT/scripts/docker-hosts.sh" \
  "$OUT/scripts/setup-encrypted-data.sh" "$OUT/scripts/backup-encrypted.sh" \
  "$OUT/scripts/restore-encrypted.sh" "$OUT/scripts/build-ollama-dory2.sh"
# Los datos y la configuración con secretos no deben quedar legibles para todos.
# El directorio de certificados debe seguir siendo recorrible por el usuario
# `node` del contenedor (lee /certs/ldap-ca.crt): solo la clave TLS es privada.
chmod 755 "$OUT/certs" 2>/dev/null || true
chmod 644 "$OUT"/certs/*.crt 2>/dev/null || true
chmod 600 "$OUT/.env" "$OUT/localia.env" "$OUT/localia-data.tar" \
  "$OUT/certs/tls.key" 2>/dev/null || true

cat > "$OUT/.env" <<EOF
# Variables que lee docker compose en la VM.
LOCALIA_IMAGE=$IMAGE
OLLAMA_IMAGE=$OLLAMA_IMAGE
NGINX_IMAGE=$NGINX_IMAGE
HTTP_PORT=$HTTP_PORT
HTTPS_PORT=$HTTPS_PORT
SERVER_NAME=$DOMAIN
HTTPS_PORT_SUFFIX=$HTTPS_PORT_SUFFIX
EOF

cat > "$OUT/bundle.conf" <<EOF
# Generado por prepare-bundle.sh
LOCALIA_VERSION=$VERSION
LOCALIA_IMAGE=$IMAGE
OLLAMA_IMAGE=$OLLAMA_IMAGE
NGINX_IMAGE=$NGINX_IMAGE
DOMAIN=$DOMAIN
HTTP_PORT=$HTTP_PORT
HTTPS_PORT=$HTTPS_PORT
HTTPS_PORT_SUFFIX=$HTTPS_PORT_SUFFIX
IMAGES_FILE=$IMAGES_FILE
EOF

echo
echo "==> 7/7 Calculando sumas de comprobación"
(
  cd "$OUT"
  # .env y localia.env son configuración editable: no entran en la integridad.
  find . -type f ! -name SHA256SUMS ! -name .env ! -name localia.env \
    -print0 | sort -z | xargs -0 sha256sum > SHA256SUMS
)

echo
echo "Paquete listo: $OUT"
du -sh "$OUT"
echo
echo "Puertos publicados en la VM: HTTP $HTTP_PORT · HTTPS $HTTPS_PORT"
echo "Siguiente paso, desde esta máquina:"
echo "  scp -r \"$OUT\" usuario@<IP-DE-LA-VM>:/opt/"
echo
echo "Y en la VM aislada:"
echo "  cd /opt/$(basename "$OUT") && sudo ./install.sh"
