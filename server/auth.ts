import { randomBytes, scryptSync, timingSafeEqual, createHash } from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { config, SESSION_COOKIE, CSRF_COOKIE } from './config.ts';
import * as store from './store.ts';

const SCRYPT = { N: 16384, r: 8, p: 1, maxmem: 128 * 1024 * 1024 } as const;
const KEYLEN = 64;

export function hashPassword(password: string): string {
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, KEYLEN, SCRYPT);
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString('hex')}$${hash.toString('hex')}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const [, n, r, p, saltHex, hashHex] = parts;
  try {
    const salt = Buffer.from(saltHex, 'hex');
    const expected = Buffer.from(hashHex, 'hex');
    const actual = scryptSync(password, salt, expected.length, {
      N: Number(n),
      r: Number(r),
      p: Number(p),
      maxmem: SCRYPT.maxmem,
    });
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

const sha256 = (value: string): string => createHash('sha256').update(value).digest('hex');

export interface AuthContext {
  user: store.PublicUser;
  sessionId: string;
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

  if (new Date(found.expiresAt).getTime() <= Date.now()) {
    store.deleteSession(found.sessionId);
    return null;
  }

  // Renueva la sesión cuando le queda menos de la mitad de vida.
  const half = (config.sessionDays * 86_400_000) / 2;
  if (new Date(found.expiresAt).getTime() - Date.now() < half) {
    store.touchSession(found.sessionId, new Date(Date.now() + config.sessionDays * 86_400_000).toISOString());
  }

  return { user: found.user, sessionId: found.sessionId };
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

export function csrfCookie(reply: FastifyReply): string {
  const token = randomBytes(18).toString('base64url');
  reply.setCookie(CSRF_COOKIE, token, {
    path: '/',
    httpOnly: false,
    sameSite: 'strict',
    secure: config.cookieSecure,
    expires: new Date(Date.now() + config.sessionDays * 86_400_000),
  });
  return token;
}

export function clearSessionCookie(reply: FastifyReply): void {
  // El token CSRF se conserva: no es sensible y permite volver a iniciar sesión.
  reply.clearCookie(SESSION_COOKIE, { path: '/' });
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
