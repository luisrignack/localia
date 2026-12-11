# Localia

Interfaz web mínima para [Ollama](https://ollama.com), pensada para sentirse como
la CLI pero en el navegador.

- Pregunta en una barra central y recibe la respuesta **token a token**, igual que
  `ollama run`.
- El **razonamiento** del modelo aparece en un bloque plegable con un botón `+` / `−`.
- El selector solo lista tus modelos **Gemma4** instalados en local.
- Sin dependencias, sin build y sin backend: habla directo con la API local de
  Ollama (`http://127.0.0.1:11434`), que ya permite CORS desde `localhost`.

## Requisitos

- Ollama en marcha (`ollama serve`), con algún modelo Gemma4, por ejemplo:

  ```bash
  ollama pull gemma4:e2b-it-qat
  ```

- `python3` (solo para servir los archivos estáticos).

## Uso

```bash
./start.sh
```

Abre <http://127.0.0.1:5173>. Para usar otro puerto:

```bash
PORT=8080 ./start.sh
```

Atajos: `Enter` envía, `Shift+Enter` salta de línea, `Esc` detiene la respuesta.

## Estructura

```
index.html   estructura de la página
styles.css   estilos
app.js       streaming NDJSON, razonamiento y render de Markdown
start.sh     servidor estático local
```

## Cómo funciona el streaming

`POST /api/chat` con `stream: true` devuelve NDJSON (un objeto JSON por línea).
`app.js` lee el cuerpo con `ReadableStream`, corta por `\n`, y separa
`message.thinking` (razonamiento) de `message.content` (respuesta visible).
Al terminar muestra tokens y tok/s a partir de `eval_count` / `eval_duration`.

## Ajustes rápidos

- Modelos mostrados: filtro `/^gemma4/i` en `loadModels()` dentro de `app.js`.
- Otros parámetros de generación: añade `options` al cuerpo de `streamChat()` en
  `app.js` (`temperature`, `num_ctx`, `num_predict`, `stop`, …).
