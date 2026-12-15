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
- **Archivos adjuntos**: el botón **Adjuntar** del compositor acepta `.docx`, `.xlsx`, `.pdf` y texto (`.txt`, `.md`, `.csv`…). El servidor extrae el texto y el modelo responde sobre su contenido; si el archivo no cabe, la conversación amplía su ventana de contexto hasta el límite del modelo. Solo se guarda el texto extraído (máximo 200 000 caracteres por archivo, 15 MB de subida); el archivo original no se conserva. Un PDF escaneado (sin texto) se rechaza con un aviso claro.
- **Interfaz responsive** con tema claro/oscuro y sin dependencias nativas.

## Requisitos

- **Node.js 24 o superior** (usa *type stripping* nativo y `node:sqlite`).
- **Ollama** accesible desde el servidor (por defecto `http://127.0.0.1:11434`).
- **OpenSSL** solo para generar los certificados autofirmados de desarrollo.
- Opcional: Nginx o Caddy si prefieres terminar TLS en un proxy.

## Puesta en marcha

```bash
npm install
npm run certs:dev         # CA local + certificado para localhost en certs/
cp .env.example .env      # ajusta HOST, OLLAMA_URL y MODEL_PATTERN
npm run build
npm start                 # https://127.0.0.1:9443
```

La app sirve HTTPS directamente en el puerto **9443** porque el 443 suele estar ocupado por otro servicio. El certificado lo emite una CA local (`certs/dev-ca.crt`): impórtala como autoridad de confianza en el navegador para evitar el aviso, o acepta el aviso la primera vez. `certs/` está ignorado por git.

El servidor carga `.env` automáticamente; las variables ya definidas en el entorno tienen prioridad. La primera vez que abras la web se pedirá crear la cuenta de administrador. Después, ese administrador podrá crear más cuentas desde **Usuarios** en el menú de su perfil.

### Desarrollo

```bash
npm run dev
```

Levanta la API con HTTPS en `:3001` y Vite con HTTPS en `https://localhost:9443`, con *proxy* hacia `/api`. El frontend se recarga en caliente. El primer `npm run dev` genera los certificados si faltan (`predev`); `npm run certs:dev` los regenera a mano.

### Producción en la LAN

1. Pon `HOST=0.0.0.0` en `.env` para escuchar en todas las interfaces.
2. Sirve HTTPS: o bien publica la app detrás de un proxy con TLS (recomendado) y activa `COOKIE_SECURE=1` y `TRUST_PROXY=1`; o bien define `TLS_CERT_FILE` y `TLS_KEY_FILE` para que la propia app termine TLS (en ese caso no uses `TRUST_PROXY`).
3. Abre en el cortafuegos solo el puerto TLS (el del proxy o el `PORT` de la app), no el 3000 interno.
4. Ejecuta una sola instancia de la aplicación: las generaciones activas, los modelos en memoria y el rate limiting viven en el proceso. Para escalar harían falta estado compartido o *sticky sessions*.

Con Nginx hay un ejemplo listo en [`deploy/nginx.conf.example`](deploy/nginx.conf.example):

```bash
sudo cp deploy/nginx.conf.example /etc/nginx/sites-available/localia
sudo ln -s /etc/nginx/sites-available/localia /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
```

Certificados locales con `mkcert` o Let's Encrypt (si el dominio resuelve en tu red). Sin TLS, las contraseñas viajan en claro por la LAN: no lo uses fuera de una red de confianza.

### Despliegue en una VM sin Internet

Hay un kit completo en [`deploy/offline/`](deploy/offline/README.md) para migrar la aplicación, Ollama, los modelos y los datos a una VM aislada, publicando por HTTPS con Nginx en un contenedor. Incluye `docker-compose.yml`, configuración de Nginx, generación de una CA interna y dos scripts: `scripts/prepare-bundle.sh` arma el paquete completo en una máquina con Internet e `install.sh` lo instala en la VM sin red.

**Regla de oro:** cada vez que se haga un cambio en la versión de desarrollo, hay que actualizar también `deploy/offline/` (plantillas, scripts, compose, README y ejemplos) para que el despliegue siga igual que la versión en desarrollo.

En resumen: se construyen las imágenes y se descargan los modelos en una máquina con Internet; se transfieren las imágenes (`docker save`/`docker load`), los modelos, la copia consistente de `data/` y los certificados; y en la VM solo se cargan y se arrancan. La app y Ollama no publican puertos: solo Nginx expone los puertos configurados (80/443 por defecto).

## Variables de entorno

| Variable | Por defecto | Descripción |
| --- | --- | --- |
| `HOST` | `127.0.0.1` | Interfaz de escucha. `0.0.0.0` para la LAN. |
| `PORT` | `3000` | Puerto de escucha. Con TLS directo usa otro libre (por ejemplo `9443`). |
| `TLS_CERT_FILE` | vacío | Certificado TLS (`.crt`/`.pem`). Junto con `TLS_KEY_FILE` activa HTTPS en la app. |
| `TLS_KEY_FILE` | vacío | Clave privada TLS. |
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
| `LDAP_URL` | vacío | URL del directorio (`ldaps://…`). Si está definida, activa la autenticación LDAP. |
| `LDAP_BIND_DN` / `LDAP_BIND_PASSWORD` | vacío | Cuenta de servicio para buscar usuarios. |
| `LDAP_USER_BASE_DN` | vacío | Base de búsqueda de usuarios (obligatoria con `LDAP_URL`). |
| `LDAP_USER_SEARCH_CLASS` | `person` | `objectClass` de las cuentas. |
| `LDAP_USER_SEARCH_SCOPE` | `onelevel` | `onelevel` o `subtree`. |
| `LDAP_USER_SEARCH_BEHAVIOR` | `exact` | `exact` exige el usuario completo; `subany` acepta parte del nombre. |
| `LDAP_RETRIES` | `2` | Reintentos ante fallos de red del directorio. |
| `LDAP_QUERY_SIZE_LIMIT` | `2` | Entradas máximas por búsqueda. |
| `LDAP_QUERY_TIME_LIMIT_S` | `0` | Tiempo máximo de la búsqueda en segundos; `0` sin límite. |
| `LDAP_ATTR_USERNAME` | `uid` | Atributo del nombre de usuario. |
| `LDAP_ATTR_FIRSTNAME` / `LDAP_ATTR_LASTNAME` | `givenName` / `sn` | Atributos del nombre visible. |
| `LDAP_ATTR_EMAIL` | `mail` | Atributo del correo. |
| `LDAP_TLS_CA_FILE` | vacío | CA interna para validar el certificado del LDS. |
| `LDAP_TLS_REJECT_UNAUTHORIZED` | `1` | `0` desactiva la validación TLS (solo pruebas). |
| `LDAP_CONNECT_TIMEOUT_MS` / `LDAP_TIMEOUT_MS` | `5000` / `10000` | Timeouts de conexión y operaciones. |
| `LOG_LEVEL` | `info` | Nivel de logs de Fastify. |

## Autenticación LDAP(S)

Con `LDAP_URL` definida, el login acepta usuarios del directorio además de las
cuentas locales. El flujo es:

1. La app busca la cuenta con la cuenta de servicio (`LDAP_BIND_DN`) en
   `LDAP_USER_BASE_DN`, con el `objectClass` y el ámbito configurados.
2. Comprueba la contraseña con un `bind` como el propio usuario (el directorio
   es de solo lectura: nunca se escribe ni se guarda la contraseña).
3. La primera vez crea la cuenta local con rol **Usuario** y actualiza nombre y
   correo en cada inicio de sesión.

Un administrador puede dar o quitar el rol de administrador a cualquier cuenta
desde **Usuarios**, incluidas las de LDAP. Mientras no se lo asignen, los
usuarios LDAP ven la interfaz normal. Las cuentas LDAP no pueden cambiar su
contraseña desde la app: se gestiona en el directorio.

Los valores equivalen a los de la configuración LDAP de Nuxeo que usa ETECSA
(`nuxeo.ldap.*`): `url`, `binddn`, `bindpassword`, `user.searchBaseDn`,
`user.searchClass`, `user.searchScope`, `user.searchBehavior` y
`user.mapping.*`.

Con `LDAP_USER_SEARCH_BEHAVIOR=subany` se puede entrar escribiendo solo parte
del usuario, como en Nuxeo. En ese caso, si la búsqueda devuelve más de una
cuenta, el acceso se rechaza: nunca se elige una cuenta al azar. El valor por
defecto es `exact`.

Ejemplo (LDAPS de ETECSA):

```dotenv
LDAP_URL=ldaps://lds.etecsa.cu
LDAP_BIND_DN=uid=rouser,ou=Special Users,dc=etecsa,dc=cu
LDAP_BIND_PASSWORD=...
LDAP_USER_BASE_DN=ou=etecsa.cu,ou=people,dc=etecsa,dc=cu
LDAP_USER_SEARCH_CLASS=person
LDAP_USER_SEARCH_SCOPE=onelevel
LDAP_ATTR_USERNAME=uid
LDAP_ATTR_FIRSTNAME=givenName
LDAP_ATTR_LASTNAME=sn
LDAP_ATTR_EMAIL=mail
LDAP_USER_SEARCH_BEHAVIOR=exact
LDAP_RETRIES=2
# CA interna, si el certificado del LDS no es público:
# LDAP_TLS_CA_FILE=./certs/ldap-ca.crt
```

El certificado del LDS de ETECSA lo emite la CA interna `CA-ETECSA`. El servidor
ya envía la cadena, así que puedes guardarla para validarla sin desactivar la
comprobación:

```bash
mkdir -p certs
openssl s_client -connect lds.etecsa.cu:636 -showcerts </dev/null \
  | awk '/BEGIN CERTIFICATE/,/END CERTIFICATE/' > certs/ldap-ca.crt
```

El administrador local sigue pudiendo entrar con su contraseña aunque el
directorio no esté accesible; en ese caso los usuarios LDAP reciben un error
503 explicando que el directorio no está disponible.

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

El contenedor se publica solo en `127.0.0.1`, por eso `TRUST_PROXY` va en `0`: con acceso directo, `X-Forwarded-For` se puede falsear y el límite de intentos de login por IP dejaría de servir. Ponlo en `1` solo si añades un proxy inverso de confianza delante (y entonces activa también `COOKIE_SECURE=1`).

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
- **Aviso de certificado en el navegador**: importa `certs/dev-ca.crt` como autoridad de confianza, o acepta el aviso en desarrollo.
- **`EADDRINUSE` al arrancar**: el puerto de `.env` o el 9443 de Vite está ocupado; cambia `PORT` y el `server.port` de `vite.config.ts`.
- **El login se queda en bucle tras poner TLS**: activa `COOKIE_SECURE=1` solo cuando realmente sirvas por HTTPS.
- **El streaming se corta detrás de un proxy**: desactiva el buffering y sube `proxy_read_timeout` (el ejemplo de Nginx ya lo hace).
- **La base de datos crece**: las conversaciones no se borran solas; elimina las que no necesites desde la barra lateral.

## Licencia

MIT.
