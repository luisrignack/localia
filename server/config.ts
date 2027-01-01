import { existsSync, statSync } from 'node:fs';
import { resolve } from 'node:path';

// Carga .env si existe; las variables ya definidas en el entorno tienen prioridad.
if (existsSync('.env')) {
  try {
    process.loadEnvFile('.env');
  } catch (err) {
    console.warn(`No se pudo cargar .env: ${err instanceof Error ? err.message : err}`);
  }
}

const bool = (v: string | undefined, def: boolean): boolean => {
  if (v === undefined || v === '') return def;
  return ['1', 'true', 'yes', 'on'].includes(v.toLowerCase());
};

const int = (v: string | undefined, def: number, min: number, max: number): number => {
  const n = Number.parseInt(v ?? '', 10);
  if (!Number.isFinite(n)) return def;
  return Math.min(Math.max(n, min), max);
};

const ollama = (process.env.OLLAMA_URL ?? 'http://127.0.0.1:11434').replace(/\/+$/, '');
const modelPattern =
  process.env.MODEL_PATTERN ?? '^(gemma4|minico-m2|qwen2\\.5-coder|nemotron-dory2)';

// Protección de secretos: si `.env` existe, debe ser legible solo por su
// dueño. En POSIX un grupo u otros con lectura bastaría para exponer la
// contraseña LDAP a cualquier usuario local de la máquina.
let envFileMode: number | null = null;
if (existsSync('.env')) {
  try {
    envFileMode = statSync('.env').mode;
  } catch {
    envFileMode = null;
  }
}

const tlsCertFile = process.env.TLS_CERT_FILE ? resolve(process.env.TLS_CERT_FILE) : '';
const tlsKeyFile = process.env.TLS_KEY_FILE ? resolve(process.env.TLS_KEY_FILE) : '';
if (Boolean(tlsCertFile) !== Boolean(tlsKeyFile)) {
  throw new Error('TLS_CERT_FILE y TLS_KEY_FILE deben definirse juntos');
}

if (process.env.LDAP_URL && !process.env.LDAP_USER_BASE_DN) {
  throw new Error('LDAP_URL requiere LDAP_USER_BASE_DN');
}

let modelRegex: RegExp;
try {
  modelRegex = new RegExp(modelPattern, 'i');
} catch {
  throw new Error(`MODEL_PATTERN no es una expresión regular válida: ${modelPattern}`);
}

const ldapUrl = (process.env.LDAP_URL ?? '').trim();
const ldapSearchScope = ['sub', 'subtree'].includes(
  (process.env.LDAP_USER_SEARCH_SCOPE ?? '').toLowerCase(),
)
  ? 'sub'
  : 'one';
const ldapCaFile = process.env.LDAP_TLS_CA_FILE ? resolve(process.env.LDAP_TLS_CA_FILE) : '';
const reasoningEffortValues = ['auto', 'off', 'low', 'medium', 'high', 'max'] as const;
type ReasoningEffort = (typeof reasoningEffortValues)[number];
const reasoningEffortRaw = (process.env.REASONING_EFFORT ?? 'auto').trim().toLowerCase();
const reasoningEffort: ReasoningEffort = (reasoningEffortValues as readonly string[]).includes(
  reasoningEffortRaw,
)
  ? (reasoningEffortRaw as ReasoningEffort)
  : 'auto';

export const config = {
  host: process.env.HOST ?? '127.0.0.1',
  port: int(process.env.PORT, 3000, 1, 65535),

  dataDir: resolve(process.env.DATA_DIR ?? 'data'),
  webDir: resolve(process.env.WEB_DIR ?? resolve(import.meta.dirname, '..', 'dist')),

  ollamaUrl: ollama,
  ollamaTimeoutMs: int(process.env.OLLAMA_TIMEOUT_MS, 10_000, 1_000, 120_000),
  modelPattern,
  modelRegex,
  // Modelo que usan los usuarios comunes (sin rol de administrador). El
  // administrador puede cambiarlo desde el panel de usuarios; el valor
  // guardado en la base (app_settings) manda sobre este. Por defecto el
  // Gemma 4 de 2B (e2b), el más ligero de los instalados.
  defaultUserModel:
    (process.env.DEFAULT_USER_MODEL ?? 'gemma4:e2b-it-qat').trim() || 'gemma4:e2b-it-qat',
  unloadOnSwitch: bool(process.env.UNLOAD_ON_MODEL_SWITCH, true),
  // Esfuerzo de razonamiento para modelos con «thinking». En `auto`, Minico
  // M2 (familia lfm3) usa `low` para responder en vez de gastar minutos
  // razonando con el nivel `high` de su plantilla; el resto mantiene su
  // valor por defecto. `off` desactiva el razonamiento cuando el modelo lo
  // permite (Minico siempre abre el bloque y lo reduce a `low`).
  reasoningEffort: reasoningEffort as 'auto' | 'off' | 'low' | 'medium' | 'high' | 'max',

  https: Boolean(tlsCertFile && tlsKeyFile),
  tlsCertFile,
  tlsKeyFile,

  cookieSecure: bool(process.env.COOKIE_SECURE, false),
  sessionDays: int(process.env.SESSION_DAYS, 30, 1, 365),
  // Límite absoluto de una sesión desde su creación (días). Aunque haya
  // actividad y la caducidad deslizante se renueve, nunca supera este tope:
  // pasado ese plazo hay que volver a autenticarse.
  sessionAbsoluteDays: int(process.env.SESSION_ABSOLUTE_DAYS, 30, 1, 365),
  // Cierre automático tras este tiempo sin actividad (horas). 8 h cubre una
  // jornada laboral sin cerrar la sesión en medio de una conversación.
  sessionIdleHours: int(process.env.SESSION_IDLE_HOURS, 8, 1, 168),
  // Minutos de validez de un desafío MFA pendiente tras validar la contraseña.
  mfaChallengeMinutes: int(process.env.MFA_CHALLENGE_MINUTES, 5, 1, 60),
  // Tras este número de fallos de login la cuenta se bloquea
  // LOGIN_LOCK_MINUTES minutos. 3 fallos bastan para frenar la fuerza bruta
  // sin castigar demasiado un despiste.
  loginMaxFails: int(process.env.LOGIN_MAX_FAILS, 3, 1, 20),
  loginLockMinutes: int(process.env.LOGIN_LOCK_MINUTES, 15, 1, 1440),
  // Días de validez de un enlace público nuevo. Debe poder revocarse ya.
  shareDays: int(process.env.SHARE_DAYS, 30, 1, 365),
  // Modelo de los usuarios comunes fijado por entorno. Tiene menos prioridad
  // que el guardado en la base y más que `defaultUserModel`.
  defaultModelEnv: (process.env.DEFAULT_MODEL ?? '').trim(),
  // Ventana de contexto máxima que puede elegir un usuario común. Evita que
  // una sola conversación monopolice la RAM/CPU de Ollama en instalaciones
  // pequeñas; el administrador conserva el límite completo del modelo.
  maxUserContext: int(process.env.MAX_USER_CONTEXT, 32_768, 512, 131_072),
  // Retención de datos operativos. La auditoría y los intentos de login se
  // podan periódicamente para que la base no crezca sin límite.
  auditRetentionDays: int(process.env.AUDIT_RETENTION_DAYS, 365, 1, 3650),
  loginAttemptRetentionDays: int(process.env.LOGIN_ATTEMPTS_RETENTION_DAYS, 30, 1, 3650),
  attachmentOrphanHours: int(process.env.ATTACHMENT_ORPHAN_HOURS, 24, 1, 720),
  // Cuota de almacenamiento por usuario para adjuntos (MB). Evita que una
  // sola cuenta llene el volumen /data con archivos subidos.
  maxUserStorageMb: int(process.env.MAX_USER_STORAGE_MB, 500, 1, 100_000),
  // Peticiones por minuto y por usuario a /api/attachments.
  attachmentRateLimit: int(process.env.ATTACHMENT_RATE_LIMIT, 20, 1, 600),
  // La extracción de DOCX/XLSX/PDF corre en un worker con límite de tiempo
  // y de memoria para contener archivos bomba.
  extractTimeoutMs: int(process.env.EXTRACT_TIMEOUT_MS, 20_000, 1_000, 120_000),
  extractMaxMemoryMb: int(process.env.EXTRACT_MAX_MEMORY_MB, 256, 64, 2048),
  envFileMode,
  // Número de proxies de confianza delante de la app. `true` del env se
  // interpreta como un único salto (Nginx). Un número mayor solo tiene sentido
  // con varios proxies encadenados; `0` desactiva la confianza.
  trustProxy: (() => {
    const raw = (process.env.TRUST_PROXY ?? '').trim().toLowerCase();
    if (raw === '' || raw === '0' || raw === 'false' || raw === 'no' || raw === 'off') return 0;
    if (raw === 'true' || raw === 'yes' || raw === 'on') return 1;
    const n = Number.parseInt(raw, 10);
    return Number.isFinite(n) && n > 0 ? Math.min(n, 10) : 0;
  })(),

  // Si se define, /api/setup exige la cabecera X-Setup-Token. Sin ella, el
  // alta inicial solo se acepta desde localhost. Así una instancia recién
  // instalada no queda expuesta a que cualquiera de la red cree el primer
  // administrador antes que el operador.
  setupToken: (process.env.SETUP_TOKEN ?? '').trim(),

  // Declara que DATA_DIR vive en un volumen cifrado (LUKS/dm-crypt/SQLCipher).
  // En producción el arranque avisa si no se ha declarado.
  encryptedVolume: bool(process.env.ENCRYPTED_VOLUME, false),

  maxBodyBytes: int(process.env.MAX_BODY_BYTES, 2 * 1024 * 1024, 16 * 1024, 16 * 1024 * 1024),
  streamTimeoutMs: int(process.env.STREAM_TIMEOUT_MS, 10 * 60 * 1000, 30_000, 60 * 60 * 1000),

  // Límite global de generaciones simultáneas. En instalaciones pequeñas (CPU)
  // dos o más generaciones paralelas saturan Ollama y la máquina; por defecto
  // se permiten 2 a la vez y el resto recibe 429 con mensaje claro.
  maxConcurrentGenerations: int(process.env.MAX_CONCURRENT_GENERATIONS, 2, 1, 10),

  appName: process.env.APP_NAME ?? 'IA Local',

  // Directorio LDAP(S). Con LDAP_URL definida, los usuarios que no tengan
  // cuenta local se autentican contra el directorio y se crean la primera vez.
  ldap: {
    enabled: Boolean(ldapUrl),
    url: ldapUrl,
    bindDn: (process.env.LDAP_BIND_DN ?? '').trim(),
    bindPassword: process.env.LDAP_BIND_PASSWORD ?? '',
    userBaseDn: (process.env.LDAP_USER_BASE_DN ?? '').trim(),
    userSearchClass: (process.env.LDAP_USER_SEARCH_CLASS ?? 'person').trim(),
    userSearchScope: ldapSearchScope as 'one' | 'sub',
    // 'subany' permite entrar escribiendo parte del usuario; 'exact' exige el
    // nombre completo. Con subany, una coincidencia ambigua se rechaza.
    userSearchBehavior:
      (process.env.LDAP_USER_SEARCH_BEHAVIOR ?? 'exact').toLowerCase() === 'subany'
        ? ('subany' as const)
        : ('exact' as const),
    // Reintentos ante fallos de red del directorio (no ante credenciales erróneas).
    retries: int(process.env.LDAP_RETRIES, 2, 0, 10),
    // Cuántas entradas se piden como máximo; 2 basta para detectar ambigüedad.
    querySizeLimit: int(process.env.LDAP_QUERY_SIZE_LIMIT, 2, 1, 200),
    // Límite de servidor para la búsqueda; 0 = sin límite (valor en segundos).
    queryTimeLimitSeconds: int(process.env.LDAP_QUERY_TIME_LIMIT_S, 0, 0, 120),
    attrUsername: (process.env.LDAP_ATTR_USERNAME ?? 'uid').trim(),
    attrFirstName: (process.env.LDAP_ATTR_FIRSTNAME ?? 'givenName').trim(),
    attrLastName: (process.env.LDAP_ATTR_LASTNAME ?? 'sn').trim(),
    attrEmail: (process.env.LDAP_ATTR_EMAIL ?? 'mail').trim(),
    // El acceso es de solo lectura: no se modifican datos en el directorio.
    tlsCaFile: ldapCaFile,
    tlsRejectUnauthorized: bool(process.env.LDAP_TLS_REJECT_UNAUTHORIZED, true),
    connectTimeoutMs: int(process.env.LDAP_CONNECT_TIMEOUT_MS, 5_000, 1_000, 60_000),
    timeoutMs: int(process.env.LDAP_TIMEOUT_MS, 10_000, 1_000, 120_000),
  },
};

export const SESSION_COOKIE = 'localia_session';
export const CSRF_COOKIE = 'localia_csrf';
export const MFA_COOKIE = 'localia_mfa';
