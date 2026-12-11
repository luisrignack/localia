# IA Local · ETECSA

Interfaz web multiusuario para [Ollama](https://ollama.com), con identidad corporativa de ETECSA, pensada para ejecutarse en la red local. Ofrece una experiencia tipo ChatGPT/Claude sobre tus propios modelos, con historial persistente, streaming token a token, razonamiento colapsable y resaltado de código profesional.

## Características

- **Identidad ETECSA** en el acceso, la cabecera, las tarjetas de inicio, los mensajes del asistente, los enlaces compartidos y los documentos generados. Incluye logotipo y favicon en `public/brand/`, con variantes para tema claro y oscuro.
- **Streaming real** desde Ollama (NDJSON → SSE), con botón de detener y regenerar.
- **Razonamiento visible**: los modelos con *thinking* muestran su proceso en un bloque plegable.
- **Historial por usuario** en SQLite: búsqueda, fijado, renombrado, borrado y agrupación por fechas.
- **Código resaltado** con Shiki (temas claro/oscuro), copia al portapapeles y lenguajes detectados automáticamente.
- **Multiusuario** con roles `admin`/`user`. Las cuentas las crea un administrador; no hay registro abierto.
- **Seguridad de sesión**: contraseñas con scrypt, sesiones en base de datos, cookies `HttpOnly` + `SameSite=Strict`, CSRF de doble envío, comprobación de `Origin`, CSP, límite de intentos y rate limiting general.
- **Selector limitado a tus modelos locales** mediante `MODEL_PATTERN` (por defecto, solo `gemma4*`). Al cambiar de modelo, el anterior se descarga de memoria si no hay generaciones en curso.
- **Exportación** de conversaciones a Markdown o JSON.
- **Gestión desde el historial**: menú de tres puntos en cada conversación para renombrarla, fijarla arriba, compartirla o eliminarla.
- **Enlaces públicos de solo lectura**: cada conversación puede compartirse con un enlace revocable. «Compartir por correo» abre el cliente de correo con asunto y mensaje listos para enviar, e incluye el enlace como hipervínculo HTML en Thunderbird.
- **Sugerencias rotativas**: 60 tarjetas de inicio sobre Python, Rust, Kubernetes, Docker, Ansible, comandos Linux, IA, LLM, MCP y Skills. Cada entrada al sistema muestra un lote distinto y mantiene el mismo durante la navegación.
- **Documentos descargables**: pide un informe o una presentación en lenguaje natural o usa los botones **Word** / **PowerPoint** del compositor. La respuesta se convierte en un `.docx` o `.pptx` profesional (portada, secciones, listas, tablas y numeración) y queda disponible en el historial para descargarla cuando quieras.
- **Interfaz responsive** con tema claro/oscuro y sin dependencias nativas.

## Requisitos

- **Node.js 24 o superior** (usa *type stripping* nativo y `node:sqlite`).
- **Ollama** accesible desde el servidor (por defecto `http://127.0.0.1:11434`).
- Opcional: Nginx o Caddy para TLS y acceso desde la LAN.

## Puesta en marcha

```bash
npm install
cp .env.example .env      # ajusta HOST, OLLAMA_URL y MODEL_PATTERN
npm run build
npm start                 # http://127.0.0.1:3000
```

El servidor carga `.env` automáticamente; las variables ya definidas en el entorno tienen prioridad. La primera vez que abras la web se pedirá crear la cuenta de administrador. Después, ese administrador podrá crear más cuentas desde **Usuarios** en el menú de su perfil.

### Desarrollo

```bash
npm run dev
```

Levanta la API en `:3000` y Vite en `:5173` con *proxy* hacia `/api`. El frontend se recarga en caliente.

### Producción en la LAN

1. Pon `HOST=0.0.0.0` en `.env` para escuchar en todas las interfaces.
2. Publica la app detrás de un proxy con TLS (recomendado) y activa `COOKIE_SECURE=1` y `TRUST_PROXY=1`.
3. Abre el puerto del proxy en el cortafuegos, no el de Node.

Con Nginx hay un ejemplo listo en [`deploy/nginx.conf.example`](deploy/nginx.conf.example):

```bash
sudo cp deploy/nginx.conf.example /etc/nginx/sites-available/localia
sudo ln -s /etc/nginx/sites-available/localia /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
```

Certificados locales con `mkcert` o Let's Encrypt (si el dominio resuelve en tu red). Sin TLS, las contraseñas viajan en claro por la LAN: no lo uses fuera de una red de confianza.

## Variables de entorno

| Variable | Por defecto | Descripción |
| --- | --- | --- |
| `HOST` | `127.0.0.1` | Interfaz de escucha. `0.0.0.0` para la LAN. |
| `PORT` | `3000` | Puerto HTTP. |
| `DATA_DIR` | `./data` | Directorio de la base de datos SQLite. |
| `WEB_DIR` | `./dist` | Directorio del frontend compilado. |
| `OLLAMA_URL` | `http://127.0.0.1:11434` | URL de Ollama. |
| `OLLAMA_TIMEOUT_MS` | `10000` | Timeout de las consultas de modelos/versión. |
| `MODEL_PATTERN` | `^gemma4` | Regex de los modelos visibles y aceptados. |
| `UNLOAD_ON_MODEL_SWITCH` | `1` | Descarga el modelo anterior al cambiarlo en una conversación. |
| `COOKIE_SECURE` | `0` | `1` cuando se sirve por HTTPS. |
| `SESSION_DAYS` | `30` | Vida de la sesión en días. |
| `TRUST_PROXY` | `0` | `1` si hay un proxy inverso de confianza. |
| `MAX_BODY_BYTES` | `2097152` | Tamaño máximo del cuerpo de una petición. |
| `STREAM_TIMEOUT_MS` | `600000` | Corte máximo de una generación. |
| `APP_NAME` | `IA Local` | Nombre mostrado en la interfaz. |
| `LOG_LEVEL` | `info` | Nivel de logs de Fastify. |

## Seguridad

- Las contraseñas se derivan con **scrypt** (N=16384, r=8, p=1) y sal aleatoria; nunca se guardan en claro.
- El token de sesión es aleatorio de 256 bits; en la base de datos solo se almacena su SHA-256.
- El token CSRF se envía en una cookie legible y debe repetirse en la cabecera `X-CSRF-Token` en cada petición que muta estado.
- Si el navegador envía `Origin`, debe coincidir con el `Host` de la petición.
- El login está limitado a 10 intentos por minuto y por IP; el resto de la API a 600 peticiones por minuto.
- La CSP solo permite scripts propios; las imágenes remotas se bloquean también en el renderizado del Markdown.
- Los modelos se filtran en el servidor: no basta con manipular el `<select>`.

## Datos y copias de seguridad

Todo vive en `DATA_DIR/localia.db` (más `-wal` y `-shm` mientras el proceso está activo) y los documentos generados en `DATA_DIR/documents/`. Para una copia consistente:

```bash
sqlite3 data/localia.db ".backup 'localia-$(date +%F).db'"
cp -a data/documents "documentos-$(date +%F)"
```

O detén el servicio y copia `DATA_DIR` completo. El borrado de un usuario o de una conversación elimina en cascada sus mensajes y también los archivos de sus documentos.

## Docker

```bash
docker compose up -d --build
```

El contenedor escucha en `127.0.0.1:3000` y guarda los datos en el volumen `localia-data`. Para que el contenedor llegue a Ollama en el host, este debe escuchar fuera de loopback:

```bash
sudo systemctl edit ollama
# [Service]
# Environment="OLLAMA_HOST=0.0.0.0:11434"
sudo systemctl restart ollama
```

Después ajusta `OLLAMA_URL` en `docker-compose.yml` si tu red Docker no resuelve `host.docker.internal`.

## Servicio del sistema

Hay una unidad de ejemplo en [`deploy/localia.service`](deploy/localia.service). Ajusta rutas y usuario y instálala:

```bash
sudo cp deploy/localia.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now localia
```

## Pruebas

```bash
npm run typecheck
npm test
```

Las pruebas cubren el flujo completo (alta de administrador, sesión, CSRF, permisos por usuario, historial, exportación, descarga de documentos, límites de login) y funciones unitarias de contraseñas, recorte de contexto, detección de documentos y generación real de `.docx`/`.pptx`. Usan un directorio temporal y no necesitan Ollama.

## API

Todas las rutas exigen sesión salvo `GET /api/status`, `GET /api/health`, `POST /api/setup` (solo la primera vez), `POST /api/auth/login` y `GET /api/shared/:token` (enlace público de solo lectura).

| Método | Ruta | Uso |
| --- | --- | --- |
| `GET` | `/api/status` | Estado de configuración y sesión. |
| `POST` | `/api/setup` | Crea el primer administrador. |
| `POST` | `/api/auth/login` / `/api/auth/logout` | Sesión. |
| `GET` | `/api/me` | Usuario actual. |
| `POST` | `/api/me/password` | Cambia la contraseña e invalida otras sesiones. |
| `GET` | `/api/models` | Modelos permitidos, estado y capacidades. |
| `GET/POST` | `/api/conversations` | Lista (con `?q=`) y crea conversaciones. |
| `GET/PATCH/DELETE` | `/api/conversations/:id` | Detalle, ajustes y borrado. |
| `GET` | `/api/conversations/:id/export?format=md\|json` | Exportación. |
| `POST/DELETE` | `/api/conversations/:id/share` | Crea o revoca el enlace público de solo lectura. |
| `GET` | `/api/shared/:token` | Lectura pública de una conversación compartida. |
| `POST` | `/api/conversations/:id/messages` | Envía un mensaje o `{ "regenerate": true }` y devuelve SSE. Acepta `document: "docx" \| "pptx"`. |
| `GET` | `/api/documents/:id` | Descarga autenticada de un documento generado (solo su propietario). |
| `GET/POST` | `/api/admin/users` | Lista y crea usuarios (admin). |
| `POST` | `/api/admin/users/:id/password` | Restablece una contraseña (admin). |
| `DELETE` | `/api/admin/users/:id` | Elimina una cuenta (admin). |

Eventos SSE: `meta`, `thinking`, `token`, `done` y `error`. El evento `done` incluye `document` con los metadatos del archivo generado y `documentError` si la conversión falló.

## Estructura

```
server/            Fastify: configuración, SQLite, auth, rutas y cliente de Ollama
  documents/       Conversión de Markdown a .docx/.pptx y almacenamiento de archivos
src/               React 19 + Vite + Tailwind 4
  components/      Sidebar, mensajes, Markdown/Shiki, diálogos
  pages/           Login y chat
  lib/             API, tipos, tema, toasts y utilidades
tests/             node:test (unitarias e integración)
deploy/            Ejemplos de Nginx y systemd
```

## Problemas frecuentes

- **“Ollama no está disponible”**: comprueba `curl $OLLAMA_URL/api/tags` desde el servidor.
- **No aparece mi modelo**: ajusta `MODEL_PATTERN`; el filtro se aplica al nombre exacto que devuelve Ollama.
- **El login se queda en bucle tras poner TLS**: activa `COOKIE_SECURE=1` solo cuando realmente sirvas por HTTPS.
- **El streaming se corta detrás de un proxy**: desactiva el buffering y sube `proxy_read_timeout` (el ejemplo de Nginx ya lo hace).
- **La base de datos crece**: las conversaciones no se borran solas; elimina las que no necesites desde la barra lateral.

## Licencia

MIT.
