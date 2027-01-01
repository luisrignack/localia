# Modelos Gemma 4, Minico M2, Qwen2.5 Coder y Nemotron Dory2.0

Enlaces de descarga, importación y datos de cada modelo.

## Modelos instalados en este equipo

| Modelo en Ollama | Peso | RAM cómoda |
| --- | --- | --- |
| `gemma4:e2b-it-qat` | 4,3 GB | 8 GB |
| `gemma4:e4b-it-qat` | 6,1 GB | 12 GB |
| `gemma4:12b-it-qat` | 7,0 GB | 16 GB |
| `minico-m2:1.7b-q8_0` | 1,85 GB | 8 GB (3 GB libres) |
| `qwen2.5-coder:3b-instruct-q5_0` | 2,3 GB | 6 GB (4 GB libres) |
| `nemotron-dory2:4b-abliterated-q4_k_m` | 2,7 GB | 8 GB (4 GB libres) |

Los seis están en el paquete offline `/FILM/localia-offline/ollama-models.tar`.

## Minico M2 1.7B Q8_0

`minico-m2:1.7b-q8_0` es un modelo de 1,7B en Q8_0 (familia `lfm3`) con
razonamiento (`thinking`) y herramientas (`tools`), sin visión ni audio. En CPU
carga en unos 5 s, ocupa unos 2 GB de RAM y responde a unos 11 tokens/s. Se
importa desde su GGUF (`Minico-M2-1.7B-Q8_0.gguf`), porque no está en el
catálogo público de Ollama:

```bash
ollama create minico-m2:1.7b-q8_0 -f - <<'EOF'
FROM /ruta/Minico-M2-1.7B-Q8_0.gguf
PARAMETER temperature 0.6
PARAMETER top_p 0.95
PARAMETER min_p 0.05
PARAMETER repeat_penalty 1.0
EOF
```

## Qwen2.5 Coder 3B Instruct Q5_0

`qwen2.5-coder:3b-instruct-q5_0` es un modelo de 3,4B en Q5_0 (familia `qwen2`)
especializado en código, con soporte de herramientas (`tools`), sin visión ni
razonamiento visible. Su ventana nativa es de 32 768 tokens. Se importa desde
su GGUF (`qwen2.5-coder-3b-instruct-q5_0.0.gguf`), porque esta etiqueta no está
en el catálogo público de Ollama:

```bash
ollama create qwen2.5-coder:3b-instruct-q5_0 -f - <<'EOF'
FROM /ruta/qwen2.5-coder-3b-instruct-q5_0.0.gguf
PARAMETER num_ctx 8192
PARAMETER temperature 0.8
EOF
```

## Nemotron Dory2.0 4B Abliterated Q4_K_M

`nemotron-dory2:4b-abliterated-q4_k_m` es un modelo de 4,1B en Q4_K_M
(familia `dory2`) con razonamiento visible (`thinking`) y herramientas
(`tools`), sin visión ni audio. Su ventana nativa es de 262 144 tokens. La
arquitectura `dory2` no está en llama.cpp del Ollama oficial 0.40.25 (falla con
`unknown model architecture: 'dory2'`): la máquina debe usar la imagen
`ollama/ollama:0.40.25-dory2`, que incluye el backend llama.cpp de la rama
`nemotron-academia` (se construye con
`deploy/offline/scripts/build-ollama-dory2.sh` o ya viene en el paquete
offline). Se importa desde su GGUF
(`NVIDIA-Nemotron-Labs-Dory2.0-4B-abliterated-Q4_K_M.0.gguf`):

```bash
ollama create nemotron-dory2:4b-abliterated-q4_k_m -f - <<'EOF'
FROM /ruta/NVIDIA-Nemotron-Labs-Dory2.0-4B-abliterated-Q4_K_M.0.gguf
PARAMETER num_ctx 8192
PARAMETER temperature 0.6
EOF
```

`MODEL_PATTERN=^(gemma4|minico-m2|qwen2\.5-coder|nemotron-dory2)` habilita
Gemma 4, Minico, Qwen2.5 Coder y Nemotron Dory2.0. El modelo por defecto de los
usuarios comunes puede seguir siendo `gemma4:e2b-it-qat` (tiene visión y
audio); un administrador puede cambiarlo desde **Usuarios y configuración** o
con `DEFAULT_USER_MODEL`.

La plantilla de Minico usa razonamiento `high` por defecto; en CPU eso puede
llevar a varios minutos de *thinking* antes de escribir la respuesta. Localia
envía `think: low` para la familia `lfm3` con `REASONING_EFFORT=auto` (valor por
defecto), de modo que empieza a responder antes y no agota `STREAM_TIMEOUT_MS`.
Puedes forzar `low`, `medium`, `high`, `max` u `off` con `REASONING_EFFORT`.

## Descargar con Ollama

Comandos:

```bash
# Modelo de 26B con 4B activos
ollama pull gemma4:26b-a4b

# Modelo de 31B
ollama pull gemma4:31b

# Variantes QAT, más pequeñas
ollama pull gemma4:26b-a4b-it-qat
ollama pull gemma4:31b-it-qat
```

Enlaces:

| Modelo | Peso | RAM cómoda | Enlace |
| --- | --- | --- | --- |
| `gemma4:26b-a4b` | 16–19 GB | 32 GB | https://ollama.com/library/gemma4:26b-a4b |
| `gemma4:26b-a4b-it-qat` | 16 GB | 32 GB | https://ollama.com/library/gemma4:26b-a4b-it-qat |
| `gemma4:31b` | 19–20 GB | 32–48 GB | https://ollama.com/library/gemma4:31b |
| `gemma4:31b-it-qat` | 19 GB | 32–48 GB | https://ollama.com/library/gemma4:31b-it-qat |

## Descargar el archivo GGUF desde Hugging Face

Modelo 26B (QAT, q4_0, 14,4 GB):

- Página: https://huggingface.co/google/gemma-4-26B-A4B-it-qat-q4_0-gguf
- Archivo: https://huggingface.co/google/gemma-4-26B-A4B-it-qat-q4_0-gguf/resolve/main/gemma-4-26B_q4_0-it.gguf

Modelo 31B (QAT, q4_0, 17,7 GB):

- Página: https://huggingface.co/google/gemma-4-31B-it-qat-q4_0-gguf
- Archivo: https://huggingface.co/google/gemma-4-31B-it-qat-q4_0-gguf/resolve/main/gemma-4-31B_q4_0-it.gguf

### Paso 1: aceptar la licencia

1. Crea una cuenta en https://huggingface.co y entra.
2. Abre la página del modelo que quieres.
3. Acepta la licencia de Google en el aviso que aparece en la página.

Sin este paso, la descarga devuelve un error 401 o 403.

### Paso 2: crear un token de acceso

1. Abre https://huggingface.co/settings/tokens.
2. Pulsa "New token".
3. Elige el tipo "Read".
4. Copia el token. Empieza por `hf_`. No lo compartas.

### Paso 3: descargar

Opción A, con el navegador:

1. Abre el enlace del archivo (`.../resolve/main/...gguf`).
2. Acepta la descarga.
3. Guarda el archivo en una carpeta con espacio libre, por ejemplo `/FILM/modelos`.

Opción B, con `curl` en la terminal:

```bash
export HF_TOKEN=hf_tu_token_aqui
mkdir -p /FILM/modelos
cd /FILM/modelos

curl -L --fail --retry 3 \
  -H "Authorization: Bearer $HF_TOKEN" \
  -o gemma-4-26B_q4_0-it.gguf \
  https://huggingface.co/google/gemma-4-26B-A4B-it-qat-q4_0-gguf/resolve/main/gemma-4-26B_q4_0-it.gguf
```

Para el 31B, cambia el nombre y el enlace:

```bash
curl -L --fail --retry 3 \
  -H "Authorization: Bearer $HF_TOKEN" \
  -o gemma-4-31B_q4_0-it.gguf \
  https://huggingface.co/google/gemma-4-31B-it-qat-q4_0-gguf/resolve/main/gemma-4-31B_q4_0-it.gguf
```

`-L` sigue las redirecciones. `--fail` corta si hay error. `--retry 3` reintenta 3 veces.

Opción C, con la herramienta `hf`:

```bash
pip install -U huggingface_hub
hf auth login
hf download google/gemma-4-26B-A4B-it-qat-q4_0-gguf --include "*.gguf" --local-dir /FILM/modelos
```

### Paso 4: comprobar la descarga

1. Mira el tamaño del archivo. El 26B debe tener unos 14,4 GB y el 31B unos 17,7 GB.
2. Comprueba que el archivo no esté cortado:

```bash
head -c 4 /FILM/modelos/gemma-4-26B_q4_0-it.gguf; echo
du -h /FILM/modelos/gemma-4-26B_q4_0-it.gguf
```

La salida debe empezar por `GGUF`. Si dice otra cosa, vuelve a descargar.

## Importar el modelo en Ollama paso a paso

### Paso 1: comprobar que Ollama funciona

```bash
systemctl status ollama --no-pager
ollama list
```

Ollama debe estar activo y responder a `ollama list`.

### Paso 2: comprobar el espacio en disco

```bash
df -h /var/lib/docker /usr/share/ollama /root
```

Ollama copia el archivo al importarlo. Necesitas libre el doble del tamaño del modelo.

### Paso 3: crear el archivo Modelfile

```bash
cd /FILM/modelos
printf 'FROM /FILM/modelos/gemma-4-26B_q4_0-it.gguf\nPARAMETER temperature 0.8\nPARAMETER num_ctx 8192\n' > Modelfile-26b
cat Modelfile-26b
```

La primera línea es obligatoria y lleva la ruta completa del archivo `.gguf`.

### Paso 4: importar

```bash
ollama create gemma4:26b-a4b-it-qat -f Modelfile-26b
```

Tarda varios minutos: copia 14,4 GB. Al final debe decir `success`.

Para el 31B, usa otro Modelfile y otro nombre:

```bash
printf 'FROM /FILM/modelos/gemma-4-31B_q4_0-it.gguf\nPARAMETER temperature 0.8\nPARAMETER num_ctx 8192\n' > Modelfile-31b
ollama create gemma4:31b-it-qat -f Modelfile-31b
```

### Paso 5: comprobar el modelo

```bash
ollama list | grep gemma4
ollama show gemma4:26b-a4b-it-qat
```

`ollama show` debe mostrar `family: gemma4` y `parameter_size: 25.8B` (o similar).

### Paso 6: hacer una prueba

```bash
ollama run gemma4:26b-a4b-it-qat "Di hola en una frase."
```

La primera respuesta tarda más, porque carga el modelo en la RAM.

### Paso 7: comprobar en la aplicación

1. Abre `https://127.0.0.1:9443`.
2. Abre una conversación y pulsa el selector de modelo.
3. El modelo nuevo debe aparecer con el nombre que pusiste.

El sistema muestra los modelos que empiezan por `gemma4`, `minico-m2`,
`qwen2.5-coder` o `nemotron-dory2`
(`MODEL_PATTERN=^(gemma4|minico-m2|qwen2\.5-coder|nemotron-dory2)`). Si añades
otro modelo, actualiza ese patrón en `.env` o `localia.env` (lo habitual es un
patrón por familia, por ejemplo `gemma4`).

### Paso 8: si algo falla

| Error | Causa | Solución |
| --- | --- | --- |
| `401` o `403` al descargar | Licencia sin aceptar o token inválido | Acepta la licencia y crea otro token |
| `invalid model name` | El nombre no cumple el formato | Usa `gemma4:26b-a4b-it-qat` |
| `no such file or directory` | Ruta equivocada en `FROM` | Usa la ruta completa del archivo |
| `unsupported architecture` | Ollama es viejo | Actualiza Ollama a 0.40.24 o más |
| `unknown model architecture: 'dory2'` | Ollama oficial sin backend `dory2` | Usa la imagen `ollama/ollama:0.40.25-dory2` (ver Nemotron Dory2.0) |
| Se queda sin memoria | RAM insuficiente | Usa una PC con 32 GB o baja `num_ctx` |

## Requisitos

- 32 GB de RAM o más para estos modelos.
- Disco libre: el doble del tamaño del archivo durante la importación.
- Esta PC tiene 14 GB de RAM. No sirve para estos modelos.
- Hugging Face puede pedir aceptar la licencia de Google. Es gratis, pero necesita una cuenta.

## Aviso sobre el paquete offline

El paquete `/FILM/localia-offline` incluye los modelos Gemma 4 de 2B, 4B y
12B, además de Minico M2 1.7B Q8_0. Para añadir el 26B o el 31B hay que
exportar los modelos de nuevo y la PC destino necesita 32 GB de RAM.
