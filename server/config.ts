import { existsSync } from 'node:fs';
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
const modelPattern = process.env.MODEL_PATTERN ?? '^gemma4';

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
const ldapSearchScope = ['sub', 'subtree'].includes((process.env.LDAP_USER_SEARCH_SCOPE ?? '').toLowerCase())
  ? 'sub'
  : 'one';
const ldapCaFile = process.env.LDAP_TLS_CA_FILE ? resolve(process.env.LDAP_TLS_CA_FILE) : '';

export const config = {
  host: process.env.HOST ?? '127.0.0.1',
  port: int(process.env.PORT, 3000, 1, 65535),

  dataDir: resolve(process.env.DATA_DIR ?? 'data'),
  webDir: resolve(process.env.WEB_DIR ?? resolve(import.meta.dirname, '..', 'dist')),

  ollamaUrl: ollama,
  ollamaTimeoutMs: int(process.env.OLLAMA_TIMEOUT_MS, 10_000, 1_000, 120_000),
  modelPattern,
  modelRegex,
  unloadOnSwitch: bool(process.env.UNLOAD_ON_MODEL_SWITCH, true),

  https: Boolean(tlsCertFile && tlsKeyFile),
  tlsCertFile,
  tlsKeyFile,

  cookieSecure: bool(process.env.COOKIE_SECURE, false),
  sessionDays: int(process.env.SESSION_DAYS, 30, 1, 365),
  trustProxy: bool(process.env.TRUST_PROXY, false),

  maxBodyBytes: int(process.env.MAX_BODY_BYTES, 2 * 1024 * 1024, 16 * 1024, 16 * 1024 * 1024),
  streamTimeoutMs: int(process.env.STREAM_TIMEOUT_MS, 10 * 60 * 1000, 30_000, 60 * 60 * 1000),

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
    userSearchBehavior: (process.env.LDAP_USER_SEARCH_BEHAVIOR ?? 'exact').toLowerCase() === 'subany'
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
