# IA Local · ETECSA

Interfaz web multiusuario para [Ollama](https://ollama.com), con identidad corporativa de ETECSA, pensada para ejecutarse en la red local. Ofrece una experiencia tipo ChatGPT/Claude sobre tus propios modelos, con historial persistente, streaming token a token, razonamiento colapsable y resaltado de código profesional.

## Características

- **Identidad ETECSA** en el acceso, la cabecera, las tarjetas de inicio, los mensajes del asistente, los enlaces compartidos y los documentos generados. Incluye logotipo y favicon en `public/brand/`, con variantes para tema claro y oscuro.
- **Streaming real** desde Ollama (NDJSON → SSE), con botón de detener y regenerar.
- **Razonamiento visible**: los modelos con *thinking* muestran su proceso en un bloque plegable. En `auto` (por defecto), Minico M2 usa esfuerzo `low` para responder en lugar de quedarse razonando; `REASONING_EFFORT` permite ajustarlo.
- **Historial por usuario** en SQLite: búsqueda, fijado, renombrado, borrado y agrupación por fechas. Al cerrar sesión y volver a entrar se aterriza siempre en una conversación nueva; las anteriores siguen disponibles desde el historial.
- **Asistentes reutilizables**: configuraciones de conversación guardadas (prompt, modelo, temperatura y contexto). Incluye los asistentes globales **Experto en Kubernetes**, **Docker**, **Linux**, **Python**, **Ansible**, **PHP** y **PostgreSQL**, cada uno con su icono y color inspirado en la tecnología; los administradores pueden publicar más asistentes globales. En las cuentas comunes los asistentes están **desactivados por defecto**: un administrador debe activarlos o desactivarlos por usuario desde **Usuarios y configuración**; mientras estén desactivados no se muestran ni se pueden usar por API. Los administradores siempre los tienen disponibles. Los asistentes nunca comparten conversaciones ni archivos, y respetan el modelo y el contexto máximos del rol. El administrador elige el estilo global de presentación (bandeja lateral, riel de iconos, bienvenida con tarjetas, dock, paleta con `Ctrl/⌘+K`, panel derecho o cinta sobre el compositor) desde **Usuarios y configuración**.
- **Código resaltado** con Shiki (temas claro/oscuro), copia al portapapeles y lenguajes detectados automáticamente.
- **Multiusuario** con roles `admin`/`user`. Las cuentas las crea un administrador; no hay registro abierto.
- **Seguridad de sesión**: contraseñas con scrypt, sesiones en base de datos con caducidad deslizante, inactividad (8 h) y **límite absoluto** (30 días), cookies `HttpOnly` + `SameSite=Strict`, CSRF de doble envío, comprobación de `Origin`, CSP, límite de intentos por usuario e IP y rate limiting general. El **doble factor (MFA TOTP)** para administradores está **activado por defecto** y puede desactivarse o reactivarse desde **Usuarios y configuración**; los códigos TOTP no se pueden reutilizar dentro de su ventana. Las cuentas desactivadas reciben el mismo error genérico que unas credenciales incorrectas.
- **Selector limitado a tus modelos locales** mediante `MODEL_PATTERN` (por defecto, `gemma4*`, `minico-m2*`, `qwen2.5-coder*` y `nemotron-dory2*`). Solo el administrador cambia de modelo; los usuarios comunes usan siempre el fijado por él. Antes de cargar un modelo nuevo se espera a que terminen las generaciones en curso del anterior y se verifica su descarga de memoria. La interfaz muestra una barra indeterminada con las fases **Liberando → Cargando → Generando**.
- **Edición de mensajes**: desde el lápiz de cualquier mensaje propio se corrige el texto, se descartan los turnos posteriores y se regenera la respuesta.
- **Citas de adjuntos**: cuando el modelo usa un archivo adjunto lo cita como `[Fuente: nombre]` y la respuesta muestra chips con las fuentes citadas.
- **Panel de consumo** (administradores): respuestas, tokens de entrada/salida, tiempo total y desglose por usuario y modelo.
- **API compatible con OpenAI**: tokens personales desde **Cuenta** con caducidad (90 días por defecto, máximo 365), alcances `chat` y `models`, rotación y revocación; `Authorization: Bearer …`, `/v1/models` y `/v1/chat/completions` con streaming SSE.
- **Exportación** de conversaciones a Markdown o JSON.
- **Gestión desde el historial**: menú de tres puntos en cada conversación para renombrarla, fijarla arriba, compartirla o eliminarla.
- **Enlaces públicos de solo lectura**: cada conversación puede compartirse con un enlace revocable e incluye las imágenes adjuntas. «Compartir por correo» abre el cliente de correo con asunto y mensaje listos para enviar, e incluye el enlace como hipervínculo HTML en Thunderbird.
- **Sugerencias rotativas**: 60 tarjetas de inicio sobre Python, Rust, Kubernetes, Docker, Ansible, comandos Linux, IA, LLM, MCP y Skills. Cada entrada al sistema muestra un lote distinto y mantiene el mismo durante la navegación.
- **Documentos descargables**: pide un informe o una presentación en lenguaje natural o usa los botones **Word** / **PowerPoint** del compositor. La respuesta se convierte en un `.docx` o `.pptx` profesional (portada, secciones, listas, tablas y numeración) y queda disponible en el historial para descargarla cuando quieras.
- **Archivos adjuntos**: el botón **Adjuntar** del compositor acepta `.docx`, `.xlsx`, `.pdf`, texto (`.txt`, `.md`, `.csv`…) e imágenes (`.png`, `.jpg`, `.webp`, `.gif`), hasta 5 por mensaje. De los documentos se guarda el texto extraído (máximo 200 000 caracteres y 15 MB por archivo) y el original no se conserva. Las imágenes (máximo 10 MB) se guardan en la base y se envían al modelo solo si tiene capacidad de visión; si el contenido no cabe, la conversación amplía su ventana de contexto hasta el límite del modelo o del rol. Un PDF escaneado (sin texto) se rechaza con un aviso claro.
- **Interfaz responsive** con tema claro/oscuro y sin dependencias nativas.

## Requisitos

- **Node.js 24 o superior** (usa *type stripping* nativo y `node:sqlite`).
- **Ollama** accesible desde el servidor (por defecto `http://127.0.0.1:11434`).
- Modelos con **razonamiento visible** y soporte de herramientas, como
  `gemma4:e2b-it-qat`/`e4b-it-qat` (con visión y audio),
  `minico-m2:1.7b-q8_0` (1,7B Q8_0, el más rápido y ligero; sin visión ni
  audio), `qwen2.5-coder:3b-instruct-q5_0` (3,4B Q5_0 especializado en código,
  con herramientas; sin visión ni audio) y
  `nemotron-dory2:4b-abliterated-q4_k_m` (4,1B Q4_K_M con razonamiento y
  herramientas; sin visión ni audio; requiere la imagen
  `ollama/ollama:0.40.25-dory2` con backend `dory2`). Consulta
  [`MODELOS-GEMMA4.md`](MODELOS-GEMMA4.md) para instalar o importar modelos.
- **OpenSSL** solo para generar los certificados autofirmados de desarrollo.
- Opcional: Nginx o Caddy si prefieres terminar TLS en un proxy.

Si buscas alternativas de modelos para CPU sin GPU, hay una lista de cuantizaciones GGUF en [`MODELOS-UNSLOTH-CPU-64GB.md`](MODELOS-UNSLOTH-CPU-64GB.md).

## Puesta en marcha

```bash
npm install
npm run certs:dev         # CA local + certificado para localhost en certs/
cp .env.example .env      # ajusta HOST, OLLAMA_URL y MODEL_PATTERN (incluye Minico, Qwen2.5 Coder y Nemotron)
npm run build
npm start                 # https://127.0.0.1:9443
```

La app sirve HTTPS directamente en el puerto **9443** porque el 443 suele estar ocupado por otro servicio. El certificado lo emite una CA local (`certs/dev-ca.crt`): impórtala como autoridad de confianza en el navegador para evitar el aviso, o acepta el aviso la primera vez. `certs/` está ignorado por git.

El servidor carga `.env` automáticamente; las variables ya definidas en el entorno tienen prioridad. El alta inicial (`POST /api/setup`) solo se acepta desde localhost salvo que definas `SETUP_TOKEN`, en cuyo caso hay que enviar la cabecera `X-Setup-Token` (útil cuando el primer acceso pasa por Nginx). En el primer arranque, pulsa **Primer arranque** en la pantalla de acceso para crear la cuenta de administrador; a continuación se muestra un secreto TOTP (y su URI `otpauth://`) que hay que añadir a una aplicación de autenticación como Google Authenticator o FreeOTP antes de obtener la sesión. Después, ese administrador podrá crear más cuentas desde **Usuarios** en el menú de su perfil; cualquier cuenta ascendida a administrador deberá enrolar su propio TOTP al entrar.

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
| `MODEL_PATTERN` | `^(gemma4\|minico-m2\|qwen2\.5-coder\|nemotron-dory2)` | Regex de los modelos visibles y aceptados. |
| `REASONING_EFFORT` | `auto` | Nivel de razonamiento (`auto`, `off`, `low`, `medium`, `high`, `max`). En `auto`, Minico M2 usa `low` y el resto su valor por defecto. |
| `UNLOAD_ON_MODEL_SWITCH` | `1` | Libera y verifica la descarga del modelo anterior antes de cargar uno nuevo, también al cambiar el modelo por defecto, en una conversación nueva o por la API compatible con OpenAI. |
| `DEFAULT_USER_MODEL` | `gemma4:e2b-it-qat` | Modelo de los usuarios comunes si no hay otro guardado en la base. |
| `DEFAULT_MODEL` | vacío | Fija el modelo de los usuarios comunes por entorno (tiene menos prioridad que la base). |
| `MAX_USER_CONTEXT` | `32768` | Ventana de contexto máxima que puede elegir un usuario común. |
| `COOKIE_SECURE` | `0` | `1` cuando se sirve por HTTPS. |
| `SETUP_TOKEN` | vacío | Si se define, `POST /api/setup` exige la cabecera `X-Setup-Token`. Sin él, el alta inicial solo se acepta desde localhost. |
| `ENCRYPTED_VOLUME` | `0` | Ponlo en `1` cuando `DATA_DIR` esté en un volumen cifrado (LUKS/dm-crypt). En producción el arranque avisa si falta; la base contiene secretos TOTP y tokens de API. |
| `SESSION_DAYS` | `30` | Vida deslizante de la sesión en días. |
| `SESSION_ABSOLUTE_DAYS` | `30` | Límite absoluto desde la creación de la sesión, aunque haya actividad. |
| `SESSION_IDLE_HOURS` | `8` | Cierra la sesión tras este tiempo sin actividad. |
| `MFA_CHALLENGE_MINUTES` | `5` | Minutos de validez del desafío TOTP tras validar la contraseña de un administrador. |
| `LOGIN_MAX_FAILS` | `3` | Fallos de contraseña antes de bloquear la pareja usuario + IP. |
| `LOGIN_LOCK_MINUTES` | `15` | Minutos que dura el bloqueo automático para esa pareja usuario + IP. |
| `SHARE_DAYS` | `30` | Días de validez de un enlace público. |
| `TRUST_PROXY` | `0` | Número de proxies inversos de confianza delante de la app (`1` para Nginx). Solo confía en saltos cuya IP sea privada o loopback. |
| `MAX_BODY_BYTES` | `2097152` | Tamaño máximo del cuerpo de una petición JSON. |
| `STREAM_TIMEOUT_MS` | `600000` | Corte máximo de una generación. |
| `MAX_CONCURRENT_GENERATIONS` | `2` | Generaciones simultáneas máximas (chat web y API OpenAI). El resto recibe `429`. |
| `MAX_USER_STORAGE_MB` | `500` | Cuota de adjuntos por usuario en MB. |
| `ATTACHMENT_RATE_LIMIT` | `20` | Subidas de adjuntos por minuto y usuario. |
| `EXTRACT_TIMEOUT_MS` / `EXTRACT_MAX_MEMORY_MB` | `20000` / `256` | Límites del worker de extracción de documentos. |
| `AUDIT_RETENTION_DAYS` | `365` | Días de auditoría que se conservan antes de podar. |
| `LOGIN_ATTEMPTS_RETENTION_DAYS` | `30` | Días que se conservan los intentos de login ya resueltos. |
| `ATTACHMENT_ORPHAN_HOURS` | `24` | Horas antes de borrar adjuntos que nunca se enviaron. |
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
- Las sesiones caducan por **inactividad** (`SESSION_IDLE_HOURS`, 8 h), por caducidad deslizante (`SESSION_DAYS`) y por un **límite absoluto** (`SESSION_ABSOLUTE_DAYS`, 30 días) que la renovación no puede superar. Cambiar contraseña, rol, desactivar la cuenta o restablecer MFA invalida las sesiones afectadas.
- El **doble factor (TOTP)** para administradores está **activado por defecto** y es una opción de **Usuarios y configuración**. Los administradores deben verificar un código **TOTP** (6 dígitos, SHA-1, periodo 30 s, ventana ±1) tras la contraseña; quien aún no lo tenga enrolado deberá configurar su aplicación en el siguiente inicio de sesión antes de recibir la cookie de sesión. Cada paso TOTP aceptado se guarda en la base y no puede reutilizarse en otro inicio de sesión. Solo si un administrador lo desactiva explícitamente los administradores podrán entrar solo con contraseña; la cuenta conserva su secreto por si se vuelve a activar. Otro administrador puede restablecer el MFA desde **Usuarios**, lo que también borra el último paso consumido.
- El bloqueo por fallos de login se aplica a la pareja **usuario + IP** (`LOGIN_MAX_FAILS` fallos durante `LOGIN_LOCK_MINUTES`), de modo que un tercero no puede dejar bloqueada la cuenta de otra persona desde otra dirección. El administrador puede desbloquear todas las IPs de una cuenta desde **Usuarios**.
- Los secretos TOTP se guardan en `localia.db`; por eso el volumen de datos debe estar cifrado en reposo (ver la sección siguiente).
- Las cuentas desactivadas responden `401 Usuario o contraseña incorrectos`, el mismo mensaje que unas credenciales inválidas; el motivo real (`cuenta desactivada`) solo queda en el registro de auditoría.
- El token CSRF se envía en una cookie legible y debe repetirse en la cabecera `X-CSRF-Token` en cada petición que muta estado.
- Si el navegador envía `Origin`, debe coincidir con el `Host` de la petición.
- El login está limitado a 10 intentos por minuto y por IP; el resto de la API a 600 peticiones por minuto.
- `/api/status` sin sesión y `/api/health` devuelven únicamente `{ "ok": true }`: no exponen versión, estado de Ollama ni si ya existe administrador. La versión se consulta solo con sesión autenticada.
- La CSP solo permite scripts propios; las imágenes remotas se bloquean también en el renderizado del Markdown.
- Los modelos se filtran en el servidor: no basta con manipular el `<select>`.

## Datos y copias de seguridad

Todo vive en `DATA_DIR/localia.db` (más `-wal` y `-shm` mientras el proceso está activo): conversaciones, mensajes, texto extraído de documentos, imágenes adjuntas y auditoría. Los documentos generados se guardan en `DATA_DIR/documents/`. El borrado de un usuario o de una conversación elimina en cascada sus mensajes y también los archivos de sus documentos.

### Cifrado en reposo y copias cifradas

**Requisito de producción:** los datos en reposo (`localia.db`, `-wal`/`-shm`, adjuntos y documentos generados) deben estar cifrados; la base incluye secretos TOTP de administradores, hashes de tokens de API y el historial de conversaciones. El SQLite integrado no activa SQLCipher, así que cifra el volumen/sistema de archivos donde vive `DATA_DIR` con LUKS2/dm-crypt (el kit offline incluye `deploy/offline/scripts/setup-encrypted-data.sh`) o usa una variante de SQLite con SQLCipher; después define `ENCRYPTED_VOLUME=1`. Sin esa variable el arranque en producción emite una advertencia. Las copias de seguridad se cifran siempre con **AES-256-GCM** mediante `server/backup.ts`:

```bash
# Genera una clave de 32 bytes (permisos 600). Guárdala fuera de esta máquina.
node server/backup.ts init-key --out /etc/localia/backup.key

# Copia consistente con VACUUM INTO + documentos, cifrada y sin texto claro.
BACKUP_KEY_FILE=/etc/localia/backup.key \
  node server/backup.ts backup --data-dir data --out backups/localia-$(date +%F).lbackup

# Restauración (detén antes el servicio; usa --force para sobrescribir).
BACKUP_KEY_FILE=/etc/localia/backup.key \
  node server/backup.ts restore --in backups/localia-$(date +%F).lbackup --data-dir data
```

El paquete `.lbackup` incluye cabecera mágica, IV aleatorio, etiqueta GCM y payload gzip; alterar el archivo o usar una clave incorrecta falla la autenticación. Rota las copias (por ejemplo 7 diarias, 4 semanales y 3 mensuales), guárdalas fuera de la VM y conserva la clave en un lugar distinto de las copias. Sin la clave no se pueden restaurar.

En Docker, `deploy/offline/scripts/backup-encrypted.sh` hace la copia usando la imagen `localia`; en la VM aislada el volumen LUKS y los backups se detallan en [`deploy/offline/README.md`](deploy/offline/README.md). La copia sencilla con `sqlite3 .backup` o `tar` sigue sirviendo solo si el destino ya está cifrado y protegido.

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

El contenedor se publica solo en `127.0.0.1`, por eso `TRUST_PROXY` va en `0`: con acceso directo, `X-Forwarded-For` se puede falsear y el límite de intentos de login por IP dejaría de servir. Ponlo en `1` solo si añades un proxy inverso de confianza delante (y entonces activa también `COOKIE_SECURE=1`). El proxy debe **sobrescribir** `X-Forwarded-For` con la IP del cliente (como hace la plantilla de Nginx del kit offline) y la app no debe ser accesible directamente desde la red; con varios proxies encadenados indica el número de saltos (`TRUST_PROXY=2`, etc.).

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
npm run lint
npm run format:check
npm test
npm run test:coverage
npm run build
npm run test:e2e   # Playwright; usa Chrome del sistema si existe o instala Chromium
```

Las pruebas cubren el flujo completo (alta de administrador con enrolamiento TOTP obligatorio, anti-reutilización de códigos, login MFA, sesión y límite absoluto, CSRF, permisos por usuario, historial, exportación, descarga de documentos, bloqueo por usuario e IP, mensaje genérico de cuentas desactivadas, backups cifrados, extracción en worker con UTF-16 y OOXML validado, cuota atómica bajo subidas simultáneas, edición de mensajes, tokens API con alcances/caducidad/rotación, fallos parciales de la API OpenAI y panel de consumo) y funciones unitarias de contraseñas, recorte de contexto, detección de documentos y generación real de `.docx`/`.pptx`. Usan un directorio temporal y no necesitan Ollama. La prueba E2E (`e2e/flow.spec.ts`) levanta un Ollama simulado y recorre alta con TOTP, adjunto, chat, descarga de Word y ajuste del doble factor.

### Pruebas DAST y carga sobre staging

Nunca las ejecutes contra producción. Prepara una instancia de staging aislada, con datos de prueba y TLS, y revisa la guía [`docs/SEGURIDAD-STAGING.md`](docs/SEGURIDAD-STAGING.md):

```bash
# Comprobaciones DAST no destructivas (status/health mínimos, cabeceras, CSRF, 401/403, login genérico)
STAGING_URL=https://staging.local CONFIRM_STAGING=1 npm run dast:staging

# Prueba de carga de adjuntos con un usuario común de staging
TARGET_URL=https://staging.local LOAD_USER=carga LOAD_PASSWORD=... \
  npm run load:attachments -- --requests 80 --concurrency 4 --size-kb 128 --max-p95-ms 3000
```

## API

Todas las rutas exigen sesión salvo `GET /api/status`, `GET /api/health`, `POST /api/setup` (solo la primera vez), `POST /api/auth/login`, `GET /api/shared/:token` y `GET /api/shared/:token/attachments/:id/content` (enlaces públicos de solo lectura).

| Método | Ruta | Uso |
| --- | --- | --- |
| `GET` | `/api/status` | Sin sesión: `{ "ok": true }`. Con sesión: usuario, `appName` y versión de Ollama. |
| `GET` | `/api/health` | Salud mínima: `{ "ok": true }`. |
| `POST` | `/api/setup` | Crea el primer administrador y abre el desafío MFA de enrolamiento. |
| `POST` | `/api/auth/login` | Valida contraseña; los administradores reciben un desafío MFA (`mfaRequired`) sin cookie de sesión. |
| `POST` | `/api/auth/mfa/setup` | Devuelve `secret` y `otpauthUrl` de un enrolamiento pendiente. |
| `POST` | `/api/auth/mfa/verify` | Verifica el código TOTP y emite la cookie de sesión. |
| `POST` | `/api/auth/logout` | Cierra la sesión. |
| `GET` | `/api/me` | Usuario actual. |
| `POST` | `/api/me/password` | Cambia la contraseña e invalida otras sesiones. |
| `GET` | `/api/models` | Modelos permitidos, estado, capacidades y límite de contexto del rol. |
| `GET/POST` | `/api/conversations` | Lista (con `?q=`) y crea conversaciones. |
| `GET/PATCH/DELETE` | `/api/conversations/:id` | Detalle, ajustes y borrado. |
| `PATCH` | `/api/conversations/:id/messages/:messageId` | Edita un mensaje del usuario y descarta los turnos posteriores. |
| `GET` | `/api/conversations/:id/export?format=md\|json` | Exportación. |
| `POST/DELETE` | `/api/conversations/:id/share` | Crea o revoca el enlace público de solo lectura. |
| `GET` | `/api/shared/:token` | Lectura pública de una conversación compartida (incluye metadatos de adjuntos). |
| `GET` | `/api/shared/:token/attachments/:id/content` | Imagen de una conversación compartida. |
| `POST` | `/api/conversations/:id/messages` | Envía un mensaje o `{ "regenerate": true }` y devuelve SSE. Acepta `document: "docx" \| "pptx"` y `attachmentIds`. |
| `POST` | `/api/conversations/:id/messages/:messageId/document` | Convierte una respuesta existente en `.docx` o `.pptx`. |
| `POST` | `/api/attachments?name=archivo` | Sube un documento o imagen (cuerpo binario). |
| `GET` | `/api/attachments/:id/content` | Sirve una imagen al propietario autenticado. |
| `DELETE` | `/api/attachments/:id` | Borra un adjunto pendiente o enviado. |
| `GET` | `/api/documents/:id` | Descarga autenticada de un documento generado (solo su propietario). |
| `GET/POST` | `/api/assistants` | Lista los asistentes visibles (solo si están activados para la cuenta), el estilo activo (`layout`) y el indicador `enabled`; permite crear asistentes. |
| `GET/PATCH` | `/api/admin/settings/default-model` | Consulta o fija el modelo de los usuarios comunes (admin). |
| `GET/PATCH` | `/api/admin/settings/assistant-layout` | Consulta o fija el estilo global de asistentes (`sidebar\|rail\|welcome\|dock\|command\|panel\|strip`, admin). |
| `GET/PATCH` | `/api/admin/settings/admin-mfa` | Consulta o activa/desactiva el doble factor obligatorio para administradores (admin). |
| `GET/POST` | `/api/admin/users` | Lista y crea usuarios (admin). |
| `PATCH` | `/api/admin/users/:id/role` | Cambia el rol e invalida sesiones (admin). |
| `PATCH` | `/api/admin/users/:id/disabled` | Activa o desactiva una cuenta (admin). |
| `POST` | `/api/admin/users/:id/unlock` | Quita el bloqueo por fallos de login (admin). |
| `POST` | `/api/admin/users/:id/password` | Restablece una contraseña (admin). |
| `DELETE` | `/api/admin/users/:id/mfa` | Restablece el MFA de otro usuario y cierra sus sesiones (admin). |
| `GET` | `/api/admin/audit?limit=N` | Últimos hechos de seguridad (admin). |
| `DELETE` | `/api/admin/users/:id` | Elimina una cuenta (admin). |
| `PATCH` | `/api/admin/users/:id/assistants` | Activa o desactiva los asistentes de un usuario común (admin). |
| `GET` | `/api/admin/usage` | Consumo agregado de tokens y respuestas por usuario y modelo (admin). |
| `GET/POST` | `/api/me/api-tokens` | Lista y crea tokens personales (`name`, `scopes`, `expiresInDays`) para la API compatible con OpenAI. |
| `POST` | `/api/me/api-tokens/:id/rotate` | Rota el secreto de un token con nueva caducidad; el anterior deja de funcionar. |
| `DELETE` | `/api/me/api-tokens/:id` | Revoca un token personal. |

### API compatible con OpenAI

Con un token personal creado en **Cuenta** se pueden usar las rutas compatibles con OpenAI sin cookies ni CSRF:

```bash
curl -H "Authorization: Bearer localia_…" http://localhost:3000/v1/models
curl -H "Authorization: Bearer localia_…" -H "Content-Type: application/json" \
  -d '{"model":"gemma4:e2b-it-qat","messages":[{"role":"user","content":"Hola"}],"stream":true}' \
  http://localhost:3000/v1/chat/completions
```

Los tokens caducan a los 90 días por defecto (`expiresInDays` entre 1 y 365), tienen alcances separados (`models` para `/v1/models`, `chat` para `/v1/chat/completions`) y se pueden rotar o revocar desde **Cuenta**. El listado muestra la fecha de caducidad, el último uso y la IP de ese uso; las altas, rotaciones y revocaciones quedan en auditoría. Un token caducado responde `401 api_key_expired`, uno sin el alcance necesario `403 insufficient_scope`.

Las peticiones quedan asociadas al usuario del token, guardan la conversación y cuentan en el panel de consumo. Los usuarios comunes solo pueden usar el modelo fijado por el administrador; los administradores necesitan MFA activado. Si Ollama falla tras generar texto, se guarda la respuesta parcial como detenida; si falla antes de generar nada, no se deja una conversación huérfana.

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
- **La base de datos crece**: las conversaciones no se borran solas; elimina las que no necesites desde la barra lateral. La auditoría, los intentos de login antiguos y los adjuntos huérfanos se podan solos según `AUDIT_RETENTION_DAYS`, `LOGIN_ATTEMPTS_RETENTION_DAYS` y `ATTACHMENT_ORPHAN_HOURS`.

## Licencia

MIT.
