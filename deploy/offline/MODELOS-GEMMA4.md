# Modelos Gemma 4, Minico M2, Qwen2.5 Coder y Nemotron Dory2.0 para IA Local

Este documento lista las URL oficiales de descarga de los modelos Gemma 4 y
cómo importar Minico M2, Qwen2.5 Coder y Nemotron Dory2.0. Prioridad del
proyecto: modelos Gemma 4 `*-it-qat` (QAT, mejor calidad en 4-bit).

## Prioridad: modelos usados por este proyecto (`-it-qat`)

Estos son los modelos que debe llevar el paquete de despliegue.

| Modelo (Ollama) | Ollama | Hugging Face (QAT oficial de Google, GGUF Q4_0) |
|---|---|---|
| `gemma4:e2b-it-qat` | https://ollama.com/library/gemma4:e2b-it-qat | https://huggingface.co/google/gemma-4-E2B-it-qat-q4_0-gguf |
| `gemma4:e4b-it-qat` | https://ollama.com/library/gemma4:e4b-it-qat | https://huggingface.co/google/gemma-4-E4B-it-qat-q4_0-gguf |
| `gemma4:12b-it-qat` | https://ollama.com/library/gemma4:12b-it-qat | https://huggingface.co/google/gemma-4-12B-it-qat-q4_0-gguf |

Comandos de descarga (Ollama):

```bash
ollama pull gemma4:e2b-it-qat
ollama pull gemma4:e4b-it-qat
ollama pull gemma4:12b-it-qat
```

### Minico M2 1.7B Q8_0

`minico-m2:1.7b-q8_0` (1,85 GB) complementa a Gemma 4: es el modelo más rápido y
ligero en CPU (unos 11 tokens/s, ~2 GB de RAM, carga en ~5 s), con razonamiento
visible y herramientas, pero **sin visión ni audio**. No está en el catálogo
público de Ollama; se importa desde `Minico-M2-1.7B-Q8_0.gguf`:

```bash
ollama create minico-m2:1.7b-q8_0 -f - <<'EOF'
FROM /ruta/Minico-M2-1.7B-Q8_0.gguf
PARAMETER temperature 0.6
PARAMETER top_p 0.95
PARAMETER min_p 0.05
PARAMETER repeat_penalty 1.0
EOF
```

El paquete offline lo incluye y
`MODEL_PATTERN=^(gemma4|minico-m2|qwen2\.5-coder|nemotron-dory2)` lo habilita
junto a Gemma 4, Qwen2.5 Coder y Nemotron Dory2.0. El modelo por defecto de
los usuarios comunes sigue siendo `gemma4:e2b-it-qat`; el administrador puede
fijar otro desde **Usuarios y configuración** o con `DEFAULT_USER_MODEL`.

### Qwen2.5 Coder 3B Instruct Q5_0

`qwen2.5-coder:3b-instruct-q5_0` (2,3 GB) es un modelo de 3,4B en Q5_0 (familia
`qwen2`) especializado en código, con herramientas (`tools`), sin visión ni
razonamiento visible. Se importa desde `qwen2.5-coder-3b-instruct-q5_0.0.gguf`:

```bash
ollama create qwen2.5-coder:3b-instruct-q5_0 -f - <<'EOF'
FROM /ruta/qwen2.5-coder-3b-instruct-q5_0.0.gguf
PARAMETER num_ctx 8192
PARAMETER temperature 0.8
EOF
```

### Nemotron Dory2.0 4B Abliterated Q4_K_M

`nemotron-dory2:4b-abliterated-q4_k_m` (2,7 GB) es un modelo de 4,1B en Q4_K_M
(familia `dory2`) con razonamiento visible (`thinking`) y herramientas
(`tools`), sin visión ni audio. La arquitectura `dory2` no está en el Ollama
oficial 0.40.25 (`unknown model architecture: 'dory2'`): usa la imagen
`ollama/ollama:0.40.25-dory2` incluida en el paquete offline (o constrúyela con
`scripts/build-ollama-dory2.sh`). Se importa desde
`NVIDIA-Nemotron-Labs-Dory2.0-4B-abliterated-Q4_K_M.0.gguf`:

```bash
ollama create nemotron-dory2:4b-abliterated-q4_k_m -f - <<'EOF'
FROM /ruta/NVIDIA-Nemotron-Labs-Dory2.0-4B-abliterated-Q4_K_M.0.gguf
PARAMETER num_ctx 8192
PARAMETER temperature 0.6
EOF
```

## Dónde más descargar los modelos `-it-qat`

Fuentes oficiales (Google):

- Colección QAT Q4_0 en Hugging Face: https://huggingface.co/collections/google/gemma-4-qat-q4-0
- Colección QAT móvil en Hugging Face: https://huggingface.co/collections/google/gemma-4-qat-mobile
- Colección Gemma 4 en Hugging Face: https://huggingface.co/collections/google/gemma-4
- Ollama (tags QAT): https://ollama.com/library/gemma4/tags
- Kaggle (Google): https://kaggle.com/models/google/gemma-4
- LM Studio: https://lmstudio.ai/models/gemma-4

Formatos QAT en Hugging Face (elige según dónde lo vas a ejecutar):

| Formato (sufijo) | Uso recomendado | Ejemplo |
|---|---|---|
| `-qat-q4_0-gguf` | llama.cpp, LM Studio, Ollama (local) | `google/gemma-4-E4B-it-qat-q4_0-gguf` |
| `-qat-w4a16-ct` | vLLM, SGLang (servidor) | `google/gemma-4-E4B-it-qat-w4a16-ct` |
| `-qat-q4_0-unquantized` | Convertir a otro formato (por ejemplo MLX) | `google/gemma-4-E4B-it-qat-q4_0-unquantized` |
| `-qat-q4_0-unquantized-assistant` | Decodificación especulativa (borrador) | `google/gemma-4-E4B-it-qat-q4_0-unquantized-assistant` |
| `-qat-mobile-transformers` / `-qat-mobile-ct` | Celulares/dispositivos móviles | Ver colección móvil |

Disponibilidad QAT en Hugging Face (Google):

- `-gguf`, `-unquantized` y `-assistant`: E2B, E4B, 12B, 26B A4B, 31B.
- `-w4a16-ct`: E2B, E4B, 12B, 31B (26B A4B no está en este formato).
- `-mobile-transformers` y `-mobile-ct`: E2B, E4B.

Repos QAT GGUF directos:
- E2B: https://huggingface.co/google/gemma-4-E2B-it-qat-q4_0-gguf
- E4B: https://huggingface.co/google/gemma-4-E4B-it-qat-q4_0-gguf
- 12B: https://huggingface.co/google/gemma-4-12B-it-qat-q4_0-gguf
- 26B A4B: https://huggingface.co/google/gemma-4-26B-A4B-it-qat-q4_0-gguf
- 31B: https://huggingface.co/google/gemma-4-31B-it-qat-q4_0-gguf

Comandos de descarga desde Hugging Face (ejemplo con E4B QAT GGUF):

```bash
# Con la CLI de Hugging Face (recomendado)
hf download google/gemma-4-E2B-it-qat-q4_0-gguf
hf download google/gemma-4-E4B-it-qat-q4_0-gguf
hf download google/gemma-4-12B-it-qat-q4_0-gguf

# Descargar un archivo GGUF directo (ejemplo E4B)
hf download hf://google/gemma-4-E4B-it-qat-q4_0-gguf/gemma-4-E4B_q4_0-it.gguf
```

Para ver archivos y tamaños antes de descargar:
- https://huggingface.co/google/gemma-4-E2B-it-qat-q4_0-gguf/tree/main
- https://huggingface.co/google/gemma-4-E4B-it-qat-q4_0-gguf/tree/main
- https://huggingface.co/google/gemma-4-12B-it-qat-q4_0-gguf/tree/main

## Modelos Unsloth para CPU (sin GPU, hasta 64 GB de RAM)

Unsloth publica GGUFs de Gemma 4 QAT. Todos corren en CPU con `llama.cpp`
(sin GPU). En una CPU sin GPU se recomienda limitar el contexto con `-c 8192`
o `-c 16384` para no gastar RAM en la caché KV.

QAT Unsloth (un solo archivo por modelo, `UD-Q4_K_XL`):

| Modelo | Repo Unsloth | Tamaño archivo | RAM recomendada |
|---|---|---|---:|
| E2B QAT | https://huggingface.co/unsloth/gemma-4-E2B-it-qat-GGUF | 2.62 GB | 3 GB |
| E4B QAT | https://huggingface.co/unsloth/gemma-4-E4B-it-qat-GGUF | 4.22 GB | 5 GB |
| 12B QAT | https://huggingface.co/unsloth/gemma-4-12b-it-qat-GGUF | 6.72 GB | 7 GB |
| 26B A4B QAT | https://huggingface.co/unsloth/gemma-4-26B-A4B-it-qat-GGUF | 14.2 GB | 15 GB |
| 31B QAT | https://huggingface.co/unsloth/gemma-4-31B-it-qat-GGUF | 17.3 GB | 18 GB |

Colección QAT de Unsloth: https://huggingface.co/collections/unsloth/gemma-4-qat

Con 64 GB de RAM entran todos, incluso el 31B QAT (18 GB + contexto).
El 26B A4B QAT es MoE (activa ~4B por token): buena opción si la CPU es lenta.

### Cuantizaciones Unsloth para CPU (no QAT, elige tamaño)

Los repos no-QAT de Unsloth traen muchas cuantizaciones (de 2-bit a BF16).
Todas usan GGUF y corren en CPU. Elige según tu RAM:

| Modelo | Repo Unsloth | Rango de tamaños | RAM sugerida (64 GB) |
|---|---|---|---|
| E2B | https://huggingface.co/unsloth/gemma-4-E2B-it-GGUF | 2.29 GB (UD-IQ2_M) a 9.31 GB (BF16) | Cualquier quant |
| E4B | https://huggingface.co/unsloth/gemma-4-E4B-it-GGUF | 3.55 GB (UD-IQ2_M) a 15.1 GB (BF16) | Cualquier quant |
| 12B | https://huggingface.co/unsloth/gemma-4-12b-it-GGUF | 4.21 GB (UD-IQ2_M) a 23.8 GB (BF16) | Hasta Q8/BF16 |
| 26B A4B | https://huggingface.co/unsloth/gemma-4-26B-A4B-it-GGUF | 9.92 GB (UD-IQ2_XXS) a 50.5 GB (BF16) | Hasta Q5/Q6 (BF16 no cabe) |
| 31B | https://huggingface.co/unsloth/gemma-4-31B-it-GGUF | 8.53 GB (UD-IQ2_XXS) a 61.4 GB (BF16) | Hasta Q4/Q5 (BF16 no cabe) |

Colección no-QAT de Unsloth: https://huggingface.co/collections/unsloth/gemma-4

Recomendación para CPU sin GPU: usa los QAT (`UD-Q4_K_XL`) por calidad y
tamaño. Si la RAM/CPU es muy justa, baja a `UD-Q2_K_XL` o `UD-IQ2_M`.

Nota: Unsloth solo recomienda una cuantización QAT por modelo (`UD-Q4_K_XL`).

## Otros modelos Gemma 4 (familia completa)

| Modelo | Ollama | Hugging Face (repo oficial) |
|---|---|---|
| E2B (base / IT) | https://ollama.com/library/gemma4:e2b | https://huggingface.co/google/gemma-4-E2B / https://huggingface.co/google/gemma-4-E2B-it |
| E4B (base / IT) | https://ollama.com/library/gemma4:e4b | https://huggingface.co/google/gemma-4-E4B / https://huggingface.co/google/gemma-4-E4B-it |
| 12B (base / IT) | https://ollama.com/library/gemma4:12b | https://huggingface.co/google/gemma-4-12B / https://huggingface.co/google/gemma-4-12B-it |
| 26B A4B MoE (base / IT) | https://ollama.com/library/gemma4:26b-a4b | https://huggingface.co/google/gemma-4-26B-A4B / https://huggingface.co/google/gemma-4-26B-A4B-it |
| 31B (base / IT) | https://ollama.com/library/gemma4:31b | https://huggingface.co/google/gemma-4-31B / https://huggingface.co/google/gemma-4-31B-it |

> Nota: los tamaños cambian según la cuantización. En Ollama revisa los tags. En Hugging Face revisa "Files and versions" de cada repo.

## Otras fuentes oficiales

- Página oficial Gemma 4 (Google): https://deepmind.google/models/gemma/gemma-4
- Guía QAT de Gemma: https://gemma.ai/get-started/qat
- Docker Hub: https://hub.docker.com/r/ai/gemma4

## Regla para el paquete de despliegue

En el paquete para la PC remota se copian los modelos Gemma 4, Minico M2,
Qwen2.5 Coder y Nemotron Dory2.0. El script `scripts/prepare-bundle.sh` ya
exporta por defecto:

- `gemma4:e4b-it-qat`
- `gemma4:e2b-it-qat`
- `gemma4:12b-it-qat`
- `minico-m2:1.7b-q8_0`
- `qwen2.5-coder:3b-instruct-q5_0`
- `nemotron-dory2:4b-abliterated-q4_k_m` (requiere la imagen
  `ollama/ollama:0.40.25-dory2`, que `prepare-bundle.sh` incluye por defecto)

Para exportar otros modelos Gemma 4, usa `--model`:

```bash
./scripts/prepare-bundle.sh --model gemma4:e2b-it-qat --model gemma4:12b-it-qat
```
