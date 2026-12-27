# Pruebas DAST/Pentest y carga de adjuntos sobre staging

Guía para ejecutar las pruebas del punto 16 del plan de remediación sin tocar
producción. El repositorio incluye dos scripts no destructivos y una lista de
comprobaciones para complementarlos con una herramienta DAST (OWASP ZAP) o un
pentest externo.

## Reglas de seguridad

- **Nunca** ejecutes estos scripts contra producción ni contra una VM con
  datos reales de usuarios.
- Prepara una instancia **staging** aislada (red separada o cortafuegos),
  con base de datos de prueba, TLS y credenciales de prueba.
- No uses contraseñas reales ni copies `localia.env` de producción.
- Los scripts solo hacen peticiones HTTP acotadas; no lanzan fuzzing masivo ni
  borran datos. Aun así, revisa el alcance con quien administre staging.
- Al terminar, si la prueba de carga dejó adjuntos con `--keep`, bórralos o
  recrea el entorno de staging.
- Guarda los resultados (salida JSON/consola) en el expediente de seguridad,
  nunca las cookies ni contraseñas.

## 1. Preparar staging

1. Despliega la versión a validar con `deploy/offline/` o Docker Compose en
   staging y usa una URL de staging (por ejemplo `https://staging.local`).
2. Crea un administrador (el doble factor TOTP está activado por defecto, así
   que deberá enrolarlo) y un **usuario común** dedicado a las pruebas de carga,
   por ejemplo `carga` / contraseña temporal. No uses una cuenta administradora
   para la carga: su login exige MFA salvo que se desactive expresamente en
   **Usuarios**.
3. Para medir capacidad de subida con más de 20 peticiones por minuto, sube
   temporalmente en el `localia.env` de staging:

   ```dotenv
   ATTACHMENT_RATE_LIMIT=10000
   MAX_USER_STORAGE_MB=500
   ```

   Guarda los valores originales para restaurarlos. El script borra cada
   adjunto tras subirlo (`delete`), así que la cuota se libera; aun así, deja
   margen de disco.
4. Confirma que el entorno de staging es alcanzable y que su certificado es de
   pruebas (usa `--insecure` solo en staging).

## 2. Comprobaciones DAST básicas

```bash
# Desde la raíz del repositorio en la máquina que alcanza staging
STAGING_URL=https://staging.local \
CONFIRM_STAGING=1 \
npm run dast:staging
```

O con argumentos:

```bash
npm run dast:staging -- --url https://staging.local --confirm-staging
```

El script comprueba:

- `/api/health` y `/api/status` sin sesión devuelven solo `{"ok":true}` (sin
  versión ni estado de Ollama ni `setupRequired`).
- Cabeceras `X-Content-Type-Options`, CSP y `Referrer-Policy`.
- `/api/me` y `/api/admin/users` sin sesión devuelven `401`.
- `POST /api/auth/login` sin token CSRF devuelve `403`.
- Un login con usuario inexistente devuelve `401` con mensaje genérico.
- Un enlace público inexistente devuelve `404`.

Salida esperada: `N/N comprobaciones correctas` y código de salida 0. Si falla
una comprobación, guarda la salida y corrige antes de continuar.

### Plataforma DAST recomendada (OWASP ZAP)

El script anterior es una línea base reproducible; para el punto 16 conviene
pasar además OWASP ZAP (baseline o full) contra la misma URL de staging:

```bash
# Ejemplo de baseline pasivo/activo ligero contra staging
docker run --rm -v "$PWD/seguridad-staging:/zap/wrk:rw" \
  ghcr.io/zaproxy/zaproxy:stable zap-baseline.py \
  -t https://staging.local -r zap-baseline.html -J zap-baseline.json
```

Opciones:

- `zap-baseline.py` para un escaneo automatizado por sesión/CI.
- `zap-full-scan.py` solo con autorización y ventana de mantenimiento de
  staging, porque lanza más peticiones activas.
- Autenticación autenticada: configura un contexto con el usuario de prueba y
  excluye las rutas que no deben mutarse. No guardes credenciales en el
  repositorio.
- Revisa también `ZAP` sobre HTTPS con el certificado de staging o importando
  `certs/ca.crt`.

Un **pentest** manual (interno o contratado) debe cubrir al menos:

- flujo de login, bloqueo por intentos, enumeración de cuentas y mensaje
  genérico de cuentas desactivadas;
- MFA TOTP de administradores: reutilización de códigos, fuerza bruta del
  desafío, expiración y restablecimiento por otro administrador;
- caducidad absoluta de sesión y cierre por inactividad;
- CSRF, `Origin`, cabeceras, CSP y cookies;
- subida de adjuntos: tipo/contenido, tamaño, cuota atómica bajo concurrencia,
  rate limit, zip/PDF bomb y extracción en worker;
- tokens de API: caducidad, alcances (`chat`/`models`), rotación, revocación y
  registro del último uso/IP;
- enlaces públicos: revocación, expiración, permisos de imágenes;
- separación por usuario (IDOR) y rutas de administración;
- despliegue: TLS, certificados, secretos y permisos de archivos.

No se ha ejecutado un pentest externo en este repositorio; esta guía deja el
procedimiento y los scripts listos para ejecutarlo sobre staging.

## 3. Prueba de carga de adjuntos

Requiere una cuenta común de staging (no administradora):

```bash
TARGET_URL=https://staging.local \
LOAD_USER=carga \
LOAD_PASSWORD='contraseña-de-staging' \
npm run load:attachments -- \
  --requests 80 \
  --concurrency 4 \
  --size-kb 128 \
  --max-p95-ms 3000
```

Parámetros:

| Opción | Defecto | Uso |
| --- | --- | --- |
| `--requests N` | `60` | Total de subidas. |
| `--concurrency N` | `4` | Clientes concurrentes (máximo 32). |
| `--size-kb N` | `128` | Tamaño de cada archivo de texto (1–2048 KB). |
| `--url URL` | `http://127.0.0.1:3000` | URL de staging. |
| `--user` / `--password` | `LOAD_USER` / `LOAD_PASSWORD` | Credenciales de prueba. |
| `--max-p95-ms N` | `5000` | Umbral de latencia p95 de subida. |
| `--allow-rate-limit` | no | Acepta respuestas 429 en vez de fallar. |
| `--keep` | no | No borra los adjuntos tras subirlos. |
| `--insecure` | no | Desactiva TLS solo en staging. |

La salida JSON incluye recuento por estado, bytes subidos, errores de red,
percentiles p50/p95/máximo de subida y borrado. El script termina con error si:

- hay errores de red, respuestas 5xx o 401/403, respuestas inesperadas (por
  ejemplo 413 por cuota) o ninguna subida 201;
- aparece un 429 y no se pasó `--allow-rate-limit` (sube
  `ATTACHMENT_RATE_LIMIT` en staging para medir capacidad);
- el p95 de subida supera `--max-p95-ms`.

Repite la prueba con varios tamaños (por ejemplo 16 KB, 128 KB, 1024 KB) y
guarda los JSON en `seguridad-staging/`. Criterios de aceptación sugeridos:
sin 5xx, p95 por debajo del umbral acordado, uso de memoria/CPU estable y la
cuota/rate limit de staging restaurando el valor original al terminar.

## 4. Evidencia y cierre

Adjunta al expediente de seguridad:

1. Fecha, versión/commit desplegado en staging y URL.
2. Salida de `npm run dast:staging` y del escaneo ZAP (HTML/JSON).
3. Salida JSON de cada escenario de carga y configuración temporal usada.
4. Hallazgos con severidad, evidencia y corrección enlazada.
5. Confirmación de que staging quedó con la configuración normal y sin datos
   de prueba nuevos.
