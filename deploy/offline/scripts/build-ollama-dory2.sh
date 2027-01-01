#!/usr/bin/env bash
set -euo pipefail

# Construye ollama/ollama:0.40.25-dory2 para poder ejecutar
# nemotron-dory2:4b-abliterated-q4_k_m en CPU.
#
# Ollama 0.40.25 usa llama.cpp fijado en b13494, que no conoce la
# arquitectura dory2. Este script reemplaza la cadena CPU de llama.cpp dentro
# de la imagen de Ollama por la rama nemotron-academia (PR ggml-org/llama.cpp
# #32766), aplicando el parche de compatibilidad de Ollama.
#
# Requiere Docker, Git e Internet en la máquina de preparación. La imagen
# resultante se guarda localmente con el tag ollama/ollama:0.40.25-dory2 y
# prepare-bundle.sh la incluye en el paquete offline.

OLLAMA_VERSION="${OLLAMA_VERSION:-0.40.25}"
OLLAMA_IMAGE="${OLLAMA_IMAGE:-ollama/ollama:0.40.25-dory2}"
OLLAMA_REPO="${OLLAMA_REPO:-https://github.com/ollama/ollama.git}"
OLLAMA_REF="${OLLAMA_REF:-v$OLLAMA_VERSION}"
LLAMA_REPO="${LLAMA_REPO:-https://github.com/shan18/llama.cpp.git}"
LLAMA_BRANCH="${LLAMA_BRANCH:-nemotron-academia}"
LLAMA_REF="${LLAMA_REF:-98738892f86939ae07284cf42bee617f5e3fa748}"
BUILDER_IMAGE="${BUILDER_IMAGE:-localia/ollama-dory-builder:24.04}"
WORK_DIR="${WORK_DIR:-${TMPDIR:-/tmp}/localia-ollama-dory2}"

die() { echo "ERROR: $*" >&2; exit 1; }
trap 'echo; echo "Directorio de trabajo conservado en $WORK_DIR (bórralo si ya no lo necesitas)."' EXIT

command -v docker >/dev/null || die "se necesita Docker"
command -v git >/dev/null || die "se necesita Git"

mkdir -p "$WORK_DIR"
OLLAMA_SRC="$WORK_DIR/ollama-src"
LLAMA_SRC="$WORK_DIR/llama-src"
PAYLOAD="$WORK_DIR/payload"

echo "==> 1/6 Obteniendo código de Ollama $OLLAMA_REF"
if [[ ! -d "$OLLAMA_SRC/.git" ]]; then
  git clone --depth 1 --branch "$OLLAMA_REF" "$OLLAMA_REPO" "$OLLAMA_SRC"
fi

echo "==> 2/6 Obteniendo llama.cpp ($LLAMA_BRANCH @ $LLAMA_REF)"
if [[ ! -d "$LLAMA_SRC/.git" ]]; then
  git clone --depth 1 --branch "$LLAMA_BRANCH" "$LLAMA_REPO" "$LLAMA_SRC"
fi
if [[ "$(git -C "$LLAMA_SRC" rev-parse HEAD)" != "$LLAMA_REF" ]]; then
  git -C "$LLAMA_SRC" fetch --depth 1 origin "$LLAMA_REF"
  git -C "$LLAMA_SRC" checkout --detach FETCH_HEAD
fi
printf '%s' "$LLAMA_REF" > "$OLLAMA_SRC/LLAMA_CPP_VERSION"

echo "==> 3/6 Preparando imagen compiladora (Ubuntu 24.04, misma glibc que Ollama)"
if ! docker image inspect "$BUILDER_IMAGE" >/dev/null 2>&1; then
  cat > "$WORK_DIR/Dockerfile.builder" <<'EOF'
FROM ubuntu:24.04
ENV DEBIAN_FRONTEND=noninteractive
RUN apt-get update && apt-get install -y --no-install-recommends \
    build-essential cmake ninja-build git ca-certificates \
    && rm -rf /var/lib/apt/lists/*
EOF
  docker build -t "$BUILDER_IMAGE" -f "$WORK_DIR/Dockerfile.builder" "$WORK_DIR"
fi

echo "==> 4/6 Compilando llama-server con soporte dory2"
docker run --rm \
  -v "$WORK_DIR:/work" \
  -w /work/ollama-src \
  "$BUILDER_IMAGE" bash -lc \
  'cmake -S llama/server --preset cpu -DFETCHCONTENT_SOURCE_DIR_LLAMA_CPP=/work/llama-src \
   && cmake --build build/llama-server-cpu --target llama-server --parallel "$(nproc)" \
   && cmake --install build/llama-server-cpu --component llama-server --strip'

rm -rf "$PAYLOAD"
mkdir -p "$PAYLOAD/lib"
cp -a "$OLLAMA_SRC/dist/lib/ollama" "$PAYLOAD/lib/"

echo "==> 5/6 Construyendo $OLLAMA_IMAGE"
if ! docker image inspect "ollama/ollama:$OLLAMA_VERSION" >/dev/null 2>&1; then
  docker pull "ollama/ollama:$OLLAMA_VERSION"
fi
cat > "$WORK_DIR/Dockerfile.dory2" <<EOF
FROM ollama/ollama:$OLLAMA_VERSION
COPY lib/ollama/ /usr/lib/ollama/
EOF
docker build -t "$OLLAMA_IMAGE" -f "$WORK_DIR/Dockerfile.dory2" "$PAYLOAD"

echo "==> 6/6 Verificando"
docker run --rm --entrypoint sh "$OLLAMA_IMAGE" -c '/usr/lib/ollama/llama-server --version'
echo "Imagen lista: $OLLAMA_IMAGE"
