# Despliegue de IA Local en una VM sin Internet

Guía para mover IA Local, Ollama, sus modelos y los datos a una VM aislada,
publicando la interfaz por HTTPS con un contenedor de Nginx.

> **Regla de oro:** cada vez que se haga un cambio en la versión de desarrollo,
> hay que actualizar también esta carpeta (`deploy/offline/`) para que el
> despliegue siga igual que la versión en desarrollo.

La idea es **preparar todo en una máquina con Internet** (imágenes Docker,
modelos, certificados y copia de datos) y en la VM aislada solo **cargar y
arrancar**. En la VM no se ejecuta `npm install`, `npm run build` ni
`ollama pull`.

---

## Ruta rápida

**En la máquina con Internet**, desde la raíz del repositorio:

```bash
./deploy/offline/scripts/prepare-bundle.sh \
  --domain ia.etecsa.cu \
  --ip 10.0.0.50

scp -r deploy/offline/bundle usuario@10.0.0.50:/opt/localia-offline
```

**En la VM aislada** (con Docker y Docker Compose v2 ya instalados; `curl` es
opcional, sirve para comprobar la salud al final):

```bash
cd /opt/localia-offline
sudo ./install.sh
```

El resultado queda en `https://ia.etecsa.cu`. Después distribuye
`certs/ca.crt` a los navegadores de los usuarios (sección 5).

Si el puerto **443** de la VM ya está ocupado, prepara el paquete con
`--https-port 8443` (y, si hace falta, `--http-port 8080`): la URL pasa a ser
`https://ia.etecsa.cu:8443` y el instalador comprueba la salud en ese puerto.

El script de preparación tarda bastante y necesita unos **45 GB libres**
(imágenes + modelos + datos). Sustituye el dominio y la IP por los reales;
los valores deben coincidir con el DNS/host que usarán los usuarios.

### Contenido de esta carpeta

| Archivo | Para qué sirve |
| --- | --- |
| `README.md` | Esta guía paso a paso. |
| `scripts/prepare-bundle.sh` | Construye/descarga todo y arma el paquete `bundle/` en la máquina con Internet. |
| `install.sh` | Instala el paquete en la VM aislada (se copia al bundle). |
| `scripts/generate-certs.sh` | Genera la CA interna y el certificado del servidor. |
| `docker-compose.yml` | App + Ollama + Nginx, sin publicar puertos internos. |
| `nginx/localia.conf.template` | TLS, redirect con puerto alternativo, proxy SSE y conservación del `Host`. |
| `localia.env.example` | Variables de la aplicación; se copia a `localia.env`. |
| `native/` | Unidad systemd y ejemplo de Nginx del sistema para la opción sin Docker (se copia al paquete como referencia; la instalación automática usa Docker). |

El paquete generado (`deploy/offline/bundle/`) contiene además las imágenes
Docker, los modelos, la copia de datos, los certificados y `SHA256SUMS`.

**Importante:** el paquete incluye datos sensibles (`localia-data.tar` con la
base de datos, usuarios, mensajes y documentos), puede incluir `localia.env`
con la contraseña LDAP y siempre incluye `certs/tls.key`. No lo publiques ni
lo copies a equipos no confiables. La clave `ca.key` se queda en
`deploy/offline/certs/` y no se copia al paquete.

---

## 1. Qué hay que trasladar

| Componente | Artefacto | Tamaño aproximado |
| --- | --- | --- |
| Aplicación | Imagen Docker `localia:2.0.0` | ~400 MB |
| Proxy TLS | Imagen `nginx:1.27-alpine` | ~50 MB |
| Motor de modelos | Imagen `ollama/ollama:0.40.24` (slim CPU-only) | ~0,8 GB |
| Modelos | `gemma4:e4b-it-qat` (6,15 GB) + `gemma4:e2b-it-qat` (4,34 GB) + `gemma4:12b-it-qat` (7,0 GB) + `minico-m2:1.7b-q8_0` (1,85 GB) | ~19,3 GB |
| Datos | `localia.db`, `localia.db-wal`, `localia.db-shm` y `documents/` | hoy < 1 MB; crece con los documentos |
| Configuración | `docker-compose.yml`, `.env`, `localia.env`, `nginx/localia.conf.template` | KB |
| Certificados | CA interna + certificado del servidor | KB |
| Runtime | Docker Engine + Compose, **solo si la VM no lo tiene** | según distro |
| Alternativa sin Docker | Node.js 24 + `dist/` + `node_modules` de producción + Nginx del sistema | ~250 MB |

Tamaño cómodo de disco para la VM: **70 GB o más** (SO + Docker + imágenes +
modelos + datos + copias).

### Requisitos para ejecutar cada modelo con comodidad

La inferencia es por CPU. Una GPU ayuda, pero no es obligatoria. Los valores de
velocidad son aproximados y dependen de la CPU.

| Modelo | RAM total de la PC | RAM libre al usarlo | Carga inicial | Velocidad en CPU |
| --- | --- | --- | --- | --- |
| `minico-m2:1.7b-q8_0` | 8 GB | 3 GB | ~5 s | muy rápida (~11 tok/s) |
| `gemma4:e2b-it-qat` | 8 GB | 6 GB | ~1 min | rápida |
| `gemma4:e4b-it-qat` | 12 GB | 8 GB | ~1 min | buena |
| `gemma4:12b-it-qat` | 16 GB | 10 GB | ~2,5 min | lenta: ~3 tokens/s |

Minico M2 usa 1,85 GB en disco y unos 2 GB de RAM al cargar; responde con
razonamiento visible y soporta herramientas, pero **no tiene visión ni audio**.
El modelo por defecto de los usuarios comunes sigue siendo
`gemma4:e2b-it-qat`; el administrador puede cambiarlo en **Usuarios y
configuración** o con `DEFAULT_USER_MODEL`.

Con `REASONING_EFFORT=auto` (por defecto), Localia envía `think: low` a Minico
M2 (familia `lfm3`) para que no se quede minutos razonando con el nivel `high`
de su plantilla antes de responder. Puedes ajustarlo a `off`, `low`, `medium`,
`high` o `max` en `localia.env`.

Recomendaciones:

- Deja libre la RAM que indica la tabla. Si otra aplicación la ocupa, el modelo
  usa el disco y se vuelve muy lento.
- Con 32 GB de RAM, el modelo de 12B trabaja con comodidad.
- Cada conversación usa 8192 tokens de contexto por defecto. Un contexto mayor
  consume más RAM.
- Deja libre el disco indicado. El sistema necesita espacio temporal al cargar
  un modelo.
- No uses dos modelos grandes al mismo tiempo. La configuración espera a que
  terminen las generaciones en curso, libera el modelo anterior de memoria y
  verifica su descarga antes de cargar el nuevo; la interfaz muestra las fases
  **Liberando → Cargando → Generando**.

En esta PC de prueba (14 GB de RAM, sin GPU), el modelo de 12B respondió a unos
3 tokens por segundo y tardó unos 2,5 minutos en cargar. Los modelos de 2B y 4B
funcionaron bien con la misma PC.

---

## 2. Decisiones previas

1. **¿La VM ya tiene Docker y Docker Compose?**
   - Sí: usa la opción Docker (recomendada).
   - No, pero hay un mirror interno de paquetes: instala Docker desde ese mirror.
   - No hay Docker ni mirror: usa la opción nativa con Node.js y Nginx, o instala
     Docker desde binarios estáticos (más laborioso).
2. **Nombre y certificado.** Define el nombre que usarán los usuarios, por
   ejemplo `ia.etecsa.cu`, y resuélvelo en el DNS interno a la IP de la VM. Si
   van a entrar por IP, el certificado debe incluir esa IP en `subjectAltName`.
3. **Hora.** La VM debe tener la hora correcta (chrony/NTP interno o reloj
   ajustado). Un desfase invalida el certificado TLS y las sesiones.
4. **Transferencia.** `scp` por la LAN, USB o el repositorio interno de
   artefactos. La VM no necesita salida a Internet.

---

## 3. Preparar el paquete en la máquina con Internet

Todos los comandos se ejecutan desde la raíz del repositorio.

> **Atajo:** `./deploy/offline/scripts/prepare-bundle.sh --domain ia.etecsa.cu --ip 10.0.0.50`
> ejecuta automáticamente los pasos 3.1 a 3.6 y deja el paquete listo en
> `deploy/offline/bundle/`. Los apartados siguientes explican qué hace y cómo
> hacerlo a mano si necesitas controlar algún paso.

### 3.1 Construir la imagen de la aplicación

```bash
VERSION=2.0.0
docker build -t localia:$VERSION .
```

La imagen incluye el frontend compilado, el servidor y las dependencias de
producción. No hay que copiar `node_modules` a la VM.

### 3.2 Descargar las imágenes auxiliares y empaquetarlas

```bash
docker pull nginx:1.27-alpine
# ollama/ollama:0.40.24 es la imagen slim CPU-only local ya disponible.
docker image inspect ollama/ollama:0.40.24

docker save localia:$VERSION nginx:1.27-alpine ollama/ollama:0.40.24 \
  | zstd -T0 -3 > localia-images-$VERSION.tar.zst
```

Si la VM no tiene `zstd`, genera un tar normal:

```bash
docker save localia:$VERSION nginx:1.27-alpine ollama/ollama:0.40.24 \
  > localia-images-$VERSION.tar
```

> Comprueba la arquitectura: `uname -m` debe coincidir con la de la VM. Si la
> VM es ARM, construye la imagen con `docker buildx build --platform linux/arm64`
> y descarga las variantes ARM de Nginx y Ollama.

### 3.3 Exportar los modelos

Opción limpia: descargar los tres Gemma 4 e importar Minico M2 en un volumen
temporal. Necesita Internet en esta máquina para Gemma y el GGUF de Minico.

```bash
docker volume create localia-models-export

docker run --rm -v localia-models-export:/root/.ollama \
  ollama/ollama:0.40.24 pull gemma4:e4b-it-qat

docker run --rm -v localia-models-export:/root/.ollama \
  ollama/ollama:0.40.24 pull gemma4:e2b-it-qat

docker run --rm -v localia-models-export:/root/.ollama \
  ollama/ollama:0.40.24 pull gemma4:12b-it-qat

# Minico M2 no está en el catálogo de Ollama: se importa desde su GGUF.
docker run --rm -i -v localia-models-export:/root/.ollama \
  -v /ruta/Minico-M2-1.7B-Q8_0.gguf:/tmp/minico.gguf:ro \
  ollama/ollama:0.40.24 create minico-m2:1.7b-q8_0 -f - <<'EOF'
FROM /tmp/minico.gguf
PARAMETER temperature 0.6
PARAMETER top_p 0.95
PARAMETER min_p 0.05
PARAMETER repeat_penalty 1.0
EOF

docker run --rm -v localia-models-export:/models:ro -v "$PWD":/backup \
  --entrypoint sh ollama/ollama:0.40.24 \
  -c 'tar -C /models -cf /backup/ollama-models.tar models'

docker volume rm localia-models-export
```

Opción rápida: reutilizar el volumen de Ollama que ya tienes. Incluye **todos**
los modelos del equipo (unos 27 GB con los Qwen y LFM de pruebas):

```bash
docker run --rm -v rag_ollama_data:/models:ro -v "$PWD":/backup \
  --entrypoint sh ollama/ollama:0.40.24 \
  -c 'tar -C /models -cf /backup/ollama-models.tar models'
```

El tar contiene `models/manifests`, `models/manifests-v2` (Minico),
`models/blobs` y `models/metadata`. En la VM se extrae en el volumen de
Ollama; no hace falta volver a descargar nada.

### 3.4 Copiar los datos

Detén primero la instancia actual. Si corre con systemd:

```bash
sudo systemctl stop localia
```

Si corre en Docker:

```bash
docker compose stop localia
```

Haz un checkpoint de SQLite para que el `.db` quede completo y luego empaqueta
todo el directorio `data/`:

```bash
node -e "const {DatabaseSync}=require('node:sqlite'); const db=new DatabaseSync('data/localia.db'); db.exec('PRAGMA wal_checkpoint(TRUNCATE)'); db.close()"

tar -C data -cf localia-data.tar .
```

Incluye `data/documents/`: ahí están los Word y PowerPoint ya generados.

### 3.5 Generar los certificados TLS

Para una red sin Internet no uses Let's Encrypt. Genera una **CA interna** y un
certificado de servidor con los nombres/IP que usarán los clientes:

```bash
./deploy/offline/scripts/generate-certs.sh ia.etecsa.cu 10.0.0.50
```

Salida en `deploy/offline/certs/`:

- `ca.crt`: se instala como CA de confianza en los navegadores.
- `tls.crt` y `tls.key`: los usa Nginx.
- `ca.key`: **no la copies a la VM**; guárdala en un lugar seguro. Solo se
  necesita para emitir o renovar certificados.

El certificado incluye `DNS:ia.etecsa.cu` y `IP:10.0.0.50`. Añade tantos SAN
como necesites:

```bash
./deploy/offline/scripts/generate-certs.sh ia.etecsa.cu 10.0.0.50 localia.lan 10.0.0.51
```

### 3.6 Armar el paquete

```bash
VERSION=2.0.0
BUNDLE=/tmp/localia-offline
rm -rf "$BUNDLE"
mkdir -p "$BUNDLE/nginx" "$BUNDLE/scripts" "$BUNDLE/certs" "$BUNDLE/native"

cp localia-images-$VERSION.tar.zst ollama-models.tar localia-data.tar "$BUNDLE/"
cp deploy/offline/docker-compose.yml deploy/offline/localia.env.example "$BUNDLE/"
cp deploy/offline/nginx/localia.conf.template "$BUNDLE/nginx/"
cp deploy/offline/scripts/generate-certs.sh "$BUNDLE/scripts/"
cp deploy/localia.service deploy/nginx.conf.example "$BUNDLE/native/"

# Solo el certificado de la CA y el certificado/clave del servidor.
cp deploy/offline/certs/ca.crt deploy/offline/certs/tls.crt \
   deploy/offline/certs/tls.key "$BUNDLE/certs/"

cd "$BUNDLE"
# .env y localia.env son configuración editable y quedan fuera de la integridad.
find . -type f ! -name SHA256SUMS ! -name .env ! -name localia.env \
  -print0 | sort -z | xargs -0 sha256sum > SHA256SUMS
```

Transfiere el directorio completo:

```bash
scp -r /tmp/localia-offline usuario@10.0.0.50:/opt/
```

---

## 4. Instalar en la VM aislada

### 4.1 Comprobaciones

```bash
uname -m
free -h
df -h /opt
docker --version
docker compose version
timedatectl
```

Si Docker no está instalado, instálalo desde el mirror interno o los paquetes
del sistema. La opción nativa de la sección 8 evita Docker por completo.

Si no hay mirror interno, prepara los paquetes en una máquina conectada con la
**misma distribución y versión**:

```bash
# Debian/Ubuntu (repo de la distro)
mkdir -p /tmp/docker-debs
sudo apt-get install --download-only \
  -o Dir::Cache::archives=/tmp/docker-debs \
  docker.io docker-compose-v2

# O con el repo oficial de Docker:
# docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
```

Transfiere `/tmp/docker-debs/*.deb` y en la VM:

```bash
sudo apt install /ruta/docker-debs/*.deb
sudo systemctl enable --now docker
```

En RHEL/Fedora el equivalente es:

```bash
dnf download --resolve --destdir /tmp/docker-rpms \
  docker-ce docker-ce-cli containerd.io docker-compose-plugin
# En la VM:
sudo dnf install /ruta/docker-rpms/*.rpm
```

Se necesita **Docker Compose v2** (`docker compose version`). Si solo hay
`docker-compose` v1, instala el plugin v2 o usa la opción nativa: el
`docker-compose.yml` usa `depends_on.condition` y nombres de volumen explícitos.

### 4.2 Cargar las imágenes

> **Atajo:** `sudo ./install.sh` realiza los pasos 4.2 a 4.5, verifica
> `SHA256SUMS`, restaura los volúmenes y espera a que la app responda.
> Usa `--force` para sobrescribir volúmenes con datos y `--skip-data` o
> `--skip-models` para conservarlos.

```bash
cd /opt/localia-offline
VERSION=2.0.0
sha256sum -c SHA256SUMS

# Con zstd
zstd -d localia-images-$VERSION.tar.zst -c | docker load

# O con tar normal
docker load -i localia-images-$VERSION.tar
```

Comprueba:

```bash
docker images | grep -E 'localia|nginx|ollama'
```

### 4.3 Preparar la configuración

```bash
cd /opt/localia-offline
cp localia.env.example localia.env
chmod 600 localia.env
chmod 600 certs/tls.key
```

`install.sh` escribe `SERVER_NAME`, `HTTPS_PORT` y `HTTPS_PORT_SUFFIX` en el
`.env` del paquete. Nginx sustituye esos valores en
`nginx/localia.conf.template` al arrancar, de modo que el `server_name` y el
redirect HTTP→HTTPS apuntan al nombre y al puerto correctos. Si haces la
instalación a mano, edita esas claves en `.env` antes de `docker compose up`:

```dotenv
SERVER_NAME=ia.etecsa.cu
HTTPS_PORT=8443
HTTPS_PORT_SUFFIX=:8443
```

Si cambiaste la etiqueta de la imagen, arranca con:

```bash
LOCALIA_IMAGE=localia:2.0.0 docker compose up -d
```

Revisa `localia.env`: `COOKIE_SECURE=1` y `TRUST_PROXY=1` deben estar activos
porque la app va detrás de HTTPS.

#### LDAP(S)

Si el paquete se generó con `deploy/offline/localia.env` preparado, ya trae la
configuración del directorio. Si no, añade a `localia.env` en la VM:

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
```

Los usuarios del directorio se crean la primera vez que inician sesión, con rol
Usuario. Un administrador puede ascenderlos desde **Usuarios**. El directorio se
consulta en modo solo lectura.

La app debe resolver y alcanzar `lds.etecsa.cu` desde la red Docker. Si el
certificado del LDS lo firmó una CA interna, copia su `.crt` en
`certs/ldap-ca.crt` y añade `LDAP_TLS_CA_FILE=/certs/ldap-ca.crt` (el compose
ya monta `./certs` en `/certs`). Reinicia después con `docker compose up -d`.

### 4.4 Restaurar los volúmenes

```bash
# Datos de la aplicación
docker volume create localia-data 2>/dev/null || true
docker run --rm --user root \
  -v localia-data:/data -v "$PWD":/backup localia:2.0.0 \
  sh -c 'cd /data && tar -xf /backup/localia-data.tar && chown -R node:node /data'

# Modelos de Ollama
docker volume create ollama-data 2>/dev/null || true
docker run --rm \
  -v ollama-data:/data -v "$PWD":/backup \
  --entrypoint sh ollama/ollama:0.40.24 \
  -c 'cd /data && tar -xf /backup/ollama-models.tar && chown -R root:root /data'
```

### 4.5 Arrancar

```bash
docker compose up -d
docker compose ps
docker compose logs --tail=100 localia nginx ollama
```

Los puertos publicados se toman de `HTTP_PORT` y `HTTPS_PORT` en el `.env` del
paquete (los escribe `prepare-bundle.sh`). Compruébalos con `docker compose ps`.

Prueba de salud (con `-k` porque el cliente aún no confía en la CA):

```bash
curl -k https://ia.etecsa.cu/api/health
# {"ok":true}
```

Si el DNS interno todavía no resuelve desde la VM:

```bash
curl -k --resolve ia.etecsa.cu:443:127.0.0.1 https://ia.etecsa.cu/api/health
```

Comprueba que Ollama ve los modelos:

```bash
docker compose exec ollama ollama list
```

Deben aparecer `gemma4:e4b-it-qat`, `gemma4:e2b-it-qat`,
`gemma4:12b-it-qat` y `minico-m2:1.7b-q8_0`.

---

## 5. Confiar en la CA interna en los clientes

Sin esto, el navegador mostrará un aviso de certificado. La aplicación funciona
igual después de aceptar el aviso, pero lo correcto es distribuir `ca.crt`.

- **Windows (dominio):** asígnalo por GPO a «Entidades de certificación raíz de
  confianza».
- **Windows (manual):** doble clic en `ca.crt` → Instalar certificado →
  Equipo local → Entidades de certificación raíz de confianza.
- **Linux:** copia `ca.crt` a `/usr/local/share/ca-certificates/` y ejecuta
  `sudo update-ca-certificates`.
- **macOS:** importa `ca.crt` en el llavero «Sistema» y márcalo como confiable.
- **Firefox:** usa su propio almacén. Activa
  `security.enterprise_roots.enabled=true` por política o importa la CA en
  Ajustes → Privacidad y seguridad → Certificados.

El nombre del certificado debe coincidir exactamente con la URL. Si entras por
`https://10.0.0.50`, el certificado debe tener `IP:10.0.0.50`; si entras por
`https://ia.etecsa.cu`, debe tener `DNS:ia.etecsa.cu`.

---

## 6. Cómo queda el HTTPS

```
Navegador --HTTPS HTTPS_PORT--> Nginx (TLS) --HTTP 3000--> localia --HTTP 11434--> ollama
```

- Nginx termina TLS; la app sigue hablando HTTP dentro de la red Docker.
- `nginx/localia.conf.template` se renderiza al arrancar con `SERVER_NAME` y
  `HTTPS_PORT_SUFFIX`; no hay que editar el archivo dentro de la VM.
- `COOKIE_SECURE=1` hace que las cookies de sesión solo viajen por HTTPS.
- `TRUST_PROXY=1` permite que Fastify use `X-Forwarded-For` para la IP real.
- Nginx conserva `Host` con `$http_host`. Esto es imprescindible: el backend
  compara el `Origin` del navegador con el `Host`; si el proxy lo reescribe, el
  login responde `403 Origen no permitido`.
- `proxy_buffering off` y `proxy_read_timeout 660s` mantienen el streaming SSE.
- La app y Ollama **no publican puertos** al host; solo Nginx publica
  `HTTP_PORT`/`HTTPS_PORT` (80/443 por defecto).

### Si el 443 ya está ocupado

Genera el paquete con `prepare-bundle.sh --https-port 8443` y entra por
`https://ia.etecsa.cu:8443`. El certificado no cambia: el puerto no forma parte
del SAN. Nginx usa `$http_host`, así que conserva `:8443` y el login sigue
funcionando. El instalador también usa `HTTPS_PORT` para la comprobación de
salud.

El kit escribe `HTTPS_PORT_SUFFIX=:8443` en el `.env`, y la plantilla lo usa en
el redirect: `http://ia.etecsa.cu` va a `https://ia.etecsa.cu:8443`, no al 443
de otro servicio. Si cambias el puerto después, actualiza también
`HTTPS_PORT_SUFFIX` (vacío con 443) y reinicia Nginx:

```bash
docker compose up -d nginx
```

### Si delante hay otro proxy corporativo

Ese proxy también debe conservar el `Host` original (incluido el puerto) o el
login fallará. Lo más sencillo es que los clientes lleguen directamente al
Nginx de la VM.

---

## 7. Verificación funcional

- [ ] `https://ia.etecsa.cu` abre sin aviso de certificado.
- [ ] Login con un usuario existente (los datos migrados conservan usuarios y
      contraseñas).
- [ ] Enviar un mensaje y ver el streaming token a token.
- [ ] Botón de detener y regenerar.
- [ ] Cambiar de `gemma4:e4b-it-qat` a `gemma4:e2b-it-qat`; `ollama ps` muestra
      solo el modelo nuevo después del cambio.
- [ ] Elegir `minico-m2:1.7b-q8_0` y comprobar que responde con razonamiento
      visible; con una imagen adjunta debe avisar de que no tiene visión.
- [ ] Generar un Word y un PowerPoint; descargarlos y abrirlos.
- [ ] Historial: renombrar, fijar, buscar y borrar una conversación.
- [ ] Compartir: abrir el enlace público en una ventana privada, sin sesión.
- [ ] Revocar el enlace y comprobar que deja de funcionar.
- [ ] Correo: el enlace se abre como hipervínculo en Thunderbird.
- [ ] Reiniciar con `docker compose restart`; el historial y los documentos
      siguen ahí.
- [ ] Revisar `docker compose logs` sin errores repetidos.

---

## 8. Opción nativa (sin Docker en la VM)

Si la VM no tiene Docker y no hay forma sencilla de instalarlo, se puede llevar
el runtime de Node y usar el Nginx del sistema.

### 8.1 En la máquina con Internet

```bash
npm ci
npm run build
npm prune --omit=dev

tar -czf localia-native.tar.gz \
  dist server package.json package-lock.json node_modules
```

Descarga también el tarball oficial de **Node.js 24** para la arquitectura de
la VM (`node-v24.x-linux-x64.tar.xz`) y los paquetes de Nginx del sistema.

### 8.2 En la VM

```bash
sudo mkdir -p /opt/localia /var/lib/localia /etc/localia
sudo tar -xzf localia-native.tar.gz -C /opt/localia

sudo useradd --system --home /opt/localia --shell /usr/sbin/nologin localia || true
sudo chown -R localia:localia /opt/localia /var/lib/localia
```

Instala Node 24 en `/opt/node24` y enlaza `/usr/local/bin/node`.

`/etc/localia/localia.env`:

```dotenv
HOST=127.0.0.1
PORT=3000
DATA_DIR=/var/lib/localia
WEB_DIR=/opt/localia/dist
OLLAMA_URL=http://127.0.0.1:11434
MODEL_PATTERN=^(gemma4|minico-m2)
UNLOAD_ON_MODEL_SWITCH=1
COOKIE_SECURE=1
TRUST_PROXY=1
```

Puedes servir TLS de dos formas:

- **Con Nginx del sistema (recomendado para varios servicios):** el paquete
  incluye `native/localia.service` y `native/nginx.conf.example` (en el
  repositorio, `deploy/`). Ajusta rutas, `server_name` y certificados. En Nginx
  nativo el upstream es `127.0.0.1:3000` y los certificados pueden estar en
  `/etc/ssl/localia/tls.crt` y `tls.key`.
- **Directamente en Node, sin Nginx:** copia `certs/tls.crt` y `certs/tls.key`
  (del paquete) a `/etc/ssl/localia/`, cambia el puerto a uno libre (por
  ejemplo 9443 si el 443 está ocupado) y añade a `localia.env`:

  ```dotenv
  PORT=9443
  TLS_CERT_FILE=/etc/ssl/localia/tls.crt
  TLS_KEY_FILE=/etc/ssl/localia/tls.key
  COOKIE_SECURE=1
  TRUST_PROXY=0
  ```

  El servicio quedará en `https://ia.etecsa.cu:9443` sin proxy intermedio.
  Abre solo ese puerto en el cortafuegos.

En RHEL/SELinux, permite que Nginx se conecte al backend:

```bash
sudo setsebool -P httpd_can_network_connect 1
```

La app usa `node:sqlite` y dependencias JavaScript puras, así que no hay
módulos nativos que recompilar. Copia `node_modules` de producción solo si la
arquitectura y la libc son compatibles; el tarball de Node es autocontenido.

---

## 9. Firewall y endurecimiento

```bash
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw deny 3000/tcp
sudo ufw deny 11434/tcp
```

Ajusta 80/443 a los puertos elegidos si usaste `--http-port`/`--https-port`.

- Publica solo los puertos del proxy (o el TLS directo de la app). No publiques
  3000 ni 11434.
- No hay registro abierto: crea las cuentas desde el panel de administración.
- Cambia la contraseña del administrador después de migrar.
- Protege `localia.env` y `certs/tls.key` con permisos `600`.
- Guarda `ca.key` fuera de la VM.
- Si activas HSTS, hazlo solo cuando el certificado y la CA sean estables.
- No ejecutes varias réplicas de la app: SQLite es un único escritor.
- Revisa el reloj: `timedatectl` y sincronización NTP interna.

---

## 10. Copias de seguridad y actualizaciones

Copia consistente con la app detenida:

```bash
docker compose stop localia
docker run --rm --user root \
  -v localia-data:/data -v "$PWD":/backup localia:2.0.0 \
  sh -c 'cd /data && tar -cf /backup/localia-data-$(date +%F).tar .'
docker compose start localia
```

Incluye también `localia.env`, `docker-compose.yml`, `nginx/` y `certs/`.

Para actualizar sin Internet:

1. En la máquina conectada: `docker build -t localia:2.1.0 .`.
2. `docker save localia:2.1.0 | zstd > localia-2.1.0.tar.zst`.
3. En la VM: `zstd -d ... | docker load`, cambia `LOCALIA_IMAGE` y
   `docker compose up -d`.
4. Conserva la imagen anterior para volver atrás. Las migraciones de SQLite se
   aplican al arrancar; haz una copia antes.

Nunca uses `docker compose down -v`: borra los volúmenes de datos y modelos.

---

## 11. Problemas frecuentes

| Síntoma | Causa probable | Solución |
| --- | --- | --- |
| `502 Bad Gateway` | La app no está sana o Nginx apunta mal | `docker compose logs localia`; `docker compose ps` |
| `403 Origen no permitido` al iniciar sesión | Nginx reescribe `Host` o usa `$host` con puerto no estándar | Usa `proxy_set_header Host $http_host;` en todos los proxies |
| El login no persiste | `COOKIE_SECURE=1` pero se entra por HTTP | Entra por HTTPS o, solo en pruebas, pon `COOKIE_SECURE=0` |
| El streaming se corta | Buffering del proxy o timeout corto | `proxy_buffering off`, `proxy_read_timeout 660s` |
| `database is locked` | Dos instancias de la app sobre el mismo SQLite | Deja una sola réplica/contenedor |
| `EACCES` al generar documentos | El volumen `/data` no pertenece al usuario `node` | `chown -R node:node` dentro del volumen |
| No aparecen los modelos | `MODEL_PATTERN`, `OLLAMA_URL` o modelos no restaurados | `docker compose exec ollama ollama list`; revisa `localia.env` |
| Ollama se queda sin memoria | Modelo grande + paralelismo | `OLLAMA_MAX_LOADED_MODELS=1`, `OLLAMA_NUM_PARALLEL=1`, más RAM |
| Aviso de certificado | CA no instalada, SAN incorrecto o reloj desfasado | Instala `ca.crt`, revisa el nombre/IP y la hora |
| Nginx no arranca | Falta `tls.crt`/`tls.key`, permisos o puerto ocupado | `docker compose logs nginx`; revisa el mapeo de puertos |
| El enlace compartido no abre | Token revocado o URL con host incorrecto | Vuelve a compartir; comprueba el `Origin` público |

Para validar la configuración antes de arrancar:

```bash
cp localia.env.example localia.env
docker compose config
docker run --rm \
  -e SERVER_NAME=ia.etecsa.cu -e HTTPS_PORT_SUFFIX= \
  -v "$PWD/nginx/localia.conf.template:/etc/nginx/templates/default.conf.template:ro" \
  -v "$PWD/certs:/etc/nginx/certs:ro" \
  nginx:1.27-alpine nginx -t
```
