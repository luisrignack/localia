import { randomBytes, scrypt, scryptSync, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { config, SESSION_COOKIE, CSRF_COOKIE, MFA_COOKIE } from './config.ts';
import * as store from './store.ts';

const SCRYPT = { N: 16384, r: 8, p: 1, maxmem: 128 * 1024 * 1024 } as const;
const KEYLEN = 64;

interface ScryptOptions {
  N: number;
  r: number;
  p: number;
  maxmem: number;
}

// scrypt es lento a propósito: en versión asíncrona no bloquea el resto de
// peticiones mientras deriva la contraseña.
const scryptAsync = promisify(scrypt) as (
  password: string | Buffer,
  salt: Buffer,
  keylen: number,
  options: ScryptOptions,
) => Promise<Buffer>;

const formatHash = (salt: Buffer, hash: Buffer): string =>
  `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString('hex')}$${hash.toString('hex')}`;

function parseHash(
  stored: string,
): { salt: Buffer; expected: Buffer; options: ScryptOptions } | null {
  const parts = stored.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return null;
  const [, n, r, p, saltHex, hashHex] = parts;
  try {
    const salt = Buffer.from(saltHex, 'hex');
    const expected = Buffer.from(hashHex, 'hex');
    if (!salt.length || !expected.length) return null;
    return {
      salt,
      expected,
      options: { N: Number(n), r: Number(r), p: Number(p), maxmem: SCRYPT.maxmem },
    };
  } catch {
    return null;
  }
}

export function hashPassword(password: string): string {
  const salt = randomBytes(16);
  return formatHash(salt, scryptSync(password, salt, KEYLEN, SCRYPT));
}

export async function hashPasswordAsync(password: string): Promise<string> {
  const salt = randomBytes(16);
  return formatHash(salt, await scryptAsync(password, salt, KEYLEN, SCRYPT));
}

export function verifyPassword(password: string, stored: string): boolean {
  const parsed = parseHash(stored);
  if (!parsed) return false;
  try {
    const actual = scryptSync(password, parsed.salt, parsed.expected.length, parsed.options);
    return actual.length === parsed.expected.length && timingSafeEqual(actual, parsed.expected);
  } catch {
    return false;
  }
}

export async function verifyPasswordAsync(password: string, stored: string): Promise<boolean> {
  const parsed = parseHash(stored);
  if (!parsed) return false;
  try {
    const actual = await scryptAsync(password, parsed.salt, parsed.expected.length, parsed.options);
    return actual.length === parsed.expected.length && timingSafeEqual(actual, parsed.expected);
  } catch {
    return false;
  }
}

const sha256 = (value: string): string => createHash('sha256').update(value).digest('hex');

/** Hash para guardar tokens opacos (sesión y enlace público) sin texto plano. */
export function tokenHash(value: string): string {
  return sha256(value);
}

export interface AuthContext {
  user: store.PublicUser;
  sessionId: string;
  /** Nueva fecha de expiración cuando la sesión se ha renovado; obliga a reemitir la cookie. */
  renewedUntil: string | null;
}

export function createSession(userId: string, ip: string | null, userAgent: string | null) {
  const token = randomBytes(32).toString('base64url');
  const now = new Date();
  const expiresAt = new Date(now.getTime() + config.sessionDays * 86_400_000).toISOString();
  store.insertSession(sha256(token), userId, now.toISOString(), expiresAt, ip, userAgent);
  return { token, expiresAt };
}

export function resolveSession(token: string | undefined): AuthContext | null {
  if (!token) return null;
  const found = store.getSession(sha256(token));
  if (!found) return null;

  const now = Date.now();
  if (new Date(found.expiresAt).getTime() <= now) {
    store.deleteSession(found.sessionId);
    return null;
  }

  // Límite absoluto: la renovación deslizante nunca puede extender una sesión
  // más allá de SESSION_ABSOLUTE_DAYS desde su creación. Pasado el plazo hay
  // que volver a autenticarse.
  const absoluteMs = config.sessionAbsoluteDays * 86_400_000;
  const absoluteUntil = new Date(found.createdAt).getTime() + absoluteMs;
  if (!Number.isFinite(absoluteUntil) || absoluteUntil <= now) {
    store.deleteSession(found.sessionId);
    return null;
  }

  // Cuenta desactivada: la sesión ya no vale aunque no haya caducado.
  if (found.user.disabled) {
    store.deleteSession(found.sessionId);
    return null;
  }

  // Si el doble factor para administradores está activado, exige que la
  // cuenta lo tenga enrolado. Las sesiones creadas antes de activarlo dejan
  // de ser válidas hasta que el administrador enrola o inicia con TOTP.
  if (found.user.role === 'admin' && !found.user.mfaEnabled && store.getAdminMfaRequired()) {
    store.deleteSession(found.sessionId);
    return null;
  }

  // Cierre por inactividad (8 h por defecto): si pasó ese tiempo desde la
  // última actividad, la sesión se borra y el usuario debe entrar de nuevo.
  const idleMs = config.sessionIdleHours * 3600 * 1000;
  if (found.lastSeenAt && now - new Date(found.lastSeenAt).getTime() > idleMs) {
    store.deleteSession(found.sessionId);
    return null;
  }
  // Marca actividad y renueva la caducidad deslizante sin superar el tope absoluto.
  let renewedUntil: string | null = null;
  const half = (config.sessionDays * 86_400_000) / 2;
  if (new Date(found.expiresAt).getTime() - now < half) {
    const sliding = now + config.sessionDays * 86_400_000;
    renewedUntil = new Date(Math.min(sliding, absoluteUntil)).toISOString();
    store.touchSession(found.sessionId, renewedUntil);
  } else {
    store.markSessionSeen(found.sessionId);
  }

  return { user: found.user, sessionId: found.sessionId, renewedUntil };
}

export function destroySession(sessionId: string): void {
  store.deleteSession(sessionId);
}

export function sessionCookie(reply: FastifyReply, token: string, expiresAt: string): void {
  reply.setCookie(SESSION_COOKIE, token, {
    path: '/',
    httpOnly: true,
    sameSite: 'strict',
    secure: config.cookieSecure,
    expires: new Date(expiresAt),
  });
}

export function csrfCookie(reply: FastifyReply, existingToken?: string): string {
  const token = existingToken ?? randomBytes(18).toString('base64url');
  reply.setCookie(CSRF_COOKIE, token, {
    path: '/',
    httpOnly: false,
    sameSite: 'strict',
    secure: config.cookieSecure,
    expires: new Date(Date.now() + config.sessionDays * 86_400_000),
  });
  return token;
}

/** Cookie HttpOnly del desafío MFA, limitada a las rutas /api/auth/mfa. */
export function mfaCookie(reply: FastifyReply, token: string, expiresAt: string): void {
  reply.setCookie(MFA_COOKIE, token, {
    path: '/api/auth/mfa',
    httpOnly: true,
    sameSite: 'strict',
    secure: config.cookieSecure,
    expires: new Date(expiresAt),
  });
}

export function clearMfaCookie(reply: FastifyReply): void {
  reply.clearCookie(MFA_COOKIE, { path: '/api/auth/mfa' });
}

export function clearSessionCookie(reply: FastifyReply): void {
  // El token CSRF se conserva: no es sensible y permite volver a iniciar sesión.
  reply.clearCookie(SESSION_COOKIE, { path: '/' });
  reply.clearCookie(MFA_COOKIE, { path: '/api/auth/mfa' });
}

/** Valida el token CSRF (doble envío) en métodos que mutan estado. */
export function csrfValid(req: FastifyRequest): boolean {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return true;

  const cookie = req.cookies?.[CSRF_COOKIE];
  const header = req.headers['x-csrf-token'];
  if (!cookie || typeof header !== 'string' || header.length === 0) return false;

  const a = Buffer.from(cookie);
  const b = Buffer.from(header);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Si el navegador envía Origin, debe coincidir con el host de la petición. */
export function sameOrigin(req: FastifyRequest): boolean {
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    return new URL(origin).host === req.headers.host;
  } catch {
    return false;
  }
}
