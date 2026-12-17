# Modelos de Unsloth para CPU sin GPU (64 GB de RAM)

Listado de modelos GGUF de Unsloth en Hugging Face que se pueden usar sin GPU
con `llama.cpp`, Ollama o LM Studio. Unsloth se usa para entrenar (requiere GPU);
para inferencia en CPU se usan sus cuantizaciones GGUF.

Con 64 GB de RAM conviene priorizar modelos MoE con pocos parámetros activos
(2B–4B activos) o densos de hasta ~9B. Los densos de 27B–31B entran en RAM,
pero son lentos en CPU.

## Modelos recomendados

| Modelo | Quant sugerido | Tamaño | Enlace |
| --- | --- | --- | --- |
| Qwen3.5-2B | UD-Q4_K_XL | 1,3 GB | https://huggingface.co/unsloth/Qwen3.5-2B-GGUF |
| Qwen3.5-4B | UD-Q4_K_XL | 2,9 GB | https://huggingface.co/unsloth/Qwen3.5-4B-GGUF |
| Qwen3.5-9B | UD-Q4_K_XL | 6,0 GB | https://huggingface.co/unsloth/Qwen3.5-9B-GGUF |
| Gemma 4 12B | UD-Q4_K_XL | 7,4 GB | https://huggingface.co/unsloth/gemma-4-12b-it-GGUF |
| gpt-oss-20b | UD-Q4_K_XL | 11,9 GB | https://huggingface.co/unsloth/gpt-oss-20b-GGUF |
| LFM2.5 24B A2B | UD-Q4_K_XL | 14,9 GB | https://huggingface.co/unsloth/LFM2.5-24B-A2B-GGUF |
| Gemma 4 26B A4B | UD-Q4_K_XL | 17,0 GB | https://huggingface.co/unsloth/gemma-4-26B-A4B-it-GGUF |
| Qwen3.6 35B A3B | UD-Q4_K_XL | 22,4 GB | https://huggingface.co/unsloth/Qwen3.6-35B-A3B-GGUF |
| Qwen3-Coder 30B A3B | UD-Q4_K_XL | 17,7 GB | https://huggingface.co/unsloth/Qwen3-Coder-30B-A3B-Instruct-GGUF |
| Qwen4 35B A3B | UD-Q4_K_XL | 36,2 GB (Engram ~11,5 GB, opcional offload a SSD) | https://huggingface.co/unsloth/Qwen4-35B-A3B-GGUF |

## Densos grandes (entran en 64 GB, pero lentos en CPU)

| Modelo | Quant sugerido | Tamaño | Enlace |
| --- | --- | --- | --- |
| Qwen3.8 27B | UD-Q4_K_M | 16,6 GB | https://huggingface.co/unsloth/Qwen3.8-27B-GGUF |
| Gemma 4 31B | Q4 | ~19 GB | https://huggingface.co/unsloth/gemma-4-31B-it-GGUF |

## Descarga directa de los quants sugeridos

- Qwen3.5-2B UD-Q4_K_XL:
  https://huggingface.co/unsloth/Qwen3.5-2B-GGUF/blob/main/Qwen3.5-2B-UD-Q4_K_XL.gguf
- Qwen3.5-4B UD-Q4_K_XL:
  https://huggingface.co/unsloth/Qwen3.5-4B-GGUF/blob/main/Qwen3.5-4B-UD-Q4_K_XL.gguf
- Qwen3.5-9B UD-Q4_K_XL:
  https://huggingface.co/unsloth/Qwen3.5-9B-GGUF/blob/main/Qwen3.5-9B-UD-Q4_K_XL.gguf
- Gemma 4 12B UD-Q4_K_XL:
  https://huggingface.co/unsloth/gemma-4-12b-it-GGUF/blob/main/gemma-4-12b-it-UD-Q4_K_XL.gguf
- gpt-oss-20b UD-Q4_K_XL:
  https://huggingface.co/unsloth/gpt-oss-20b-GGUF/blob/main/gpt-oss-20b-UD-Q4_K_XL.gguf
- LFM2.5 24B A2B UD-Q4_K_XL:
  https://huggingface.co/unsloth/LFM2.5-24B-A2B-GGUF/blob/main/LFM2.5-24B-A2B-UD-Q4_K_XL.gguf
- Gemma 4 26B A4B UD-Q4_K_XL:
  https://huggingface.co/unsloth/gemma-4-26B-A4B-it-GGUF/blob/main/gemma-4-26B-A4B-it-UD-Q4_K_XL.gguf
- Qwen3.6 35B A3B UD-Q4_K_XL:
  https://huggingface.co/unsloth/Qwen3.6-35B-A3B-GGUF/blob/main/Qwen3.6-35B-A3B-UD-Q4_K_XL.gguf
- Qwen3-Coder 30B A3B UD-Q4_K_XL:
  https://huggingface.co/unsloth/Qwen3-Coder-30B-A3B-Instruct-GGUF/blob/main/Qwen3-Coder-30B-A3B-Instruct-UD-Q4_K_XL.gguf
- Qwen4 35B A3B UD-Q4_K_XL (carpeta con shards):
  https://huggingface.co/unsloth/Qwen4-35B-A3B-GGUF/tree/main/UD-Q4_K_XL
- Qwen3.8 27B UD-Q4_K_M:
  https://huggingface.co/unsloth/Qwen3.8-27B-GGUF/blob/main/Qwen3.8-27B-UD-Q4_K_M.gguf

## Modelos a evitar con 64 GB

- GLM-5.3-Flash: https://huggingface.co/unsloth/GLM-5.3-Flash-GGUF (mínimo ~93 GB)
- DeepSeek-V4.1-Flash: https://huggingface.co/unsloth/DeepSeek-V4.1-Flash-1017-GGUF (mínimo ~233 GB)
- Qwen3.8-Flash-Next: https://huggingface.co/unsloth/Qwen3.8-Flash-Next-GGUF (mínimo ~66 GB)
- MiniMax-H3: https://huggingface.co/unsloth/MiniMax-H3-GGUF (>200 GB)

## Ejemplo con llama.cpp

```bash
llama-cli -hf unsloth/Qwen3.6-35B-A3B-GGUF:UD-Q4_K_XL \
  --jinja -ngl 0 -c 8192 -t $(nproc)
```

Para modelos con archivos en subcarpeta (como `Qwen4-35B-A3B`), descargar los
shards del quant y pasar la ruta del primer GGUF. Para visión, agregar el
`mmproj` correspondiente.
