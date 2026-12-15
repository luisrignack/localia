import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { config, CSRF_COOKIE, SESSION_COOKIE } from '../config.ts';
import {
  clearSessionCookie,
  createSession,
  csrfCookie,
  destroySession,
  hashPassword,
  hashPasswordAsync,
  resolveSession,
  sessionCookie,
  verifyPasswordAsync,
} from '../auth.ts';
import { authenticate } from '../security.ts';
import * as store from '../store.ts';
import { badRequest, conflict, HttpError, unauthorized } from '../errors.ts';
import { ollamaVersion } from '../ollama.ts';
import { authenticateLdap, LdapUnavailableError } from '../ldap.ts';

const usernameSchema = z
  .string()
  .trim()
  .min(3, 'El usuario debe tener al menos 3 caracteres')
  .max(32, 'El usuario no puede superar 32 caracteres')
  .regex(/^[a-zA-Z0-9._-]+$/, 'Solo se permiten letras, números, punto, guion y guion bajo');

const passwordSchema = z
  .string()
  .min(8, 'La contraseña debe tener al menos 8 caracteres')
  .max(200, 'La contraseña es demasiado larga');

// Se verifica siempre un hash para no revelar por tiempo si el usuario existe.
const DUMMY_HASH = hashPassword('localia-dummy-password');

/**
 * Login contra el directorio. Devuelve null si las credenciales no son
 * válidas y un 503 si el directorio no responde o está mal configurado.
 */
async function loginWithLdap(username: string, password: string, req: { ip: string; headers: Record<string, unknown> }) {
  try {
    const profile = await authenticateLdap(username, password);
    if (!profile) return null;

    const existing = store.findUserByUsername(profile.username);
    // El directorio nunca puede apropiarse de una cuenta local existente.
    if (existing && existing.source !== 'ldap') return null;

    // Cuenta desactivada por el admin: no debe entrar aunque el bind valga.
    if (existing?.disabled_at) return null;

    return store.upsertLdapUser(profile);
  } catch (err) {
    if (err instanceof LdapUnavailableError) {
      throw new HttpError(503, 'El directorio LDAP no está disponible. Inténtalo más tarde.');
    }
    throw err;
  }
}

export default async function authRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/status', async (req, reply) => {
    if (!req.cookies?.[CSRF_COOKIE]) csrfCookie(reply);

    const setupRequired = store.countUsers() === 0;
    const sessionToken = req.cookies?.[SESSION_COOKIE];
    const session = setupRequired ? null : resolveSession(sessionToken);

    if (session?.renewedUntil && sessionToken) {
      sessionCookie(reply, sessionToken, session.renewedUntil);
      const csrf = req.cookies?.[CSRF_COOKIE];
      if (csrf) csrfCookie(reply, csrf);
    }

    const user = session?.user ?? null;

    return {
      setupRequired,
      authenticated: Boolean(user),
      user,
      appName: config.appName,
      version: await ollamaVersion(),
    };
  });

  app.post('/api/setup', async (req, reply) => {
    if (store.countUsers() > 0) throw conflict('La aplicación ya está configurada');

    const body = z
      .object({
        username: usernameSchema,
        password: passwordSchema,
        displayName: z.string().trim().max(60).optional(),
      })
      .parse(req.body ?? {});

    let user;
    try {
      user = store.createUser({
        username: body.username,
        displayName: body.displayName || body.username,
        passwordHash: await hashPasswordAsync(body.password),
        role: 'admin',
      });
    } catch (err) {
      if (String(err).includes('UNIQUE')) throw conflict('Ese usuario ya existe');
      throw err;
    }

    const session = createSession(user.id, req.ip, req.headers['user-agent'] ?? null);
    sessionCookie(reply, session.token, session.expiresAt);
    csrfCookie(reply);
    store.touchLogin(user.id);
    store.audit({
      event: 'user_created',
      actorUserId: user.id,
      actorUsername: user.username,
      targetUserId: user.id,
      targetUsername: user.username,
      ip: req.ip,
      userAgent: req.headers['user-agent'] ?? null,
      detail: 'setup',
    });
    store.audit({
      event: 'login_ok',
      actorUserId: user.id,
      actorUsername: user.username,
      ip: req.ip,
      userAgent: req.headers['user-agent'] ?? null,
    });

    return { user };
  });

  app.post(
    '/api/auth/login',
    { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } },
    async (req, reply) => {
      const body = z
        .object({ username: z.string().trim().min(1).max(64), password: z.string().min(1).max(200) })
        .parse(req.body ?? {});

      // Bloqueo tras LOGIN_MAX_FAILS fallos (3 por defecto) durante
      // LOGIN_LOCK_MINUTES minutos. Se comprueba antes de pedir la contraseña
      // y también para cuentas LDAP: el bloqueo es local, no del directorio.
      const lockedMs = store.loginLockRemainingMs(body.username);
      if (lockedMs > 0) {
        store.audit({
          event: 'login_blocked',
          actorUsername: body.username,
          ip: req.ip,
          userAgent: req.headers['user-agent'] ?? null,
          detail: `quedan ${Math.ceil(lockedMs / 60000)} min`,
        });
        const minutes = Math.max(1, Math.ceil(lockedMs / 60000));
        throw new HttpError(
          429,
          `Cuenta bloqueada por intentos fallidos. Inténtalo de nuevo en ${minutes} min o pide a un administrador que la desbloquee.`
        );
      }

      const row = store.findUserByUsername(body.username);
      let user: store.PublicUser | null = null;

      if (row?.disabled_at) {
        // Cuenta desactivada por el admin: mensaje claro, sin revelar si la contraseña era correcta.
        await verifyPasswordAsync(body.password, DUMMY_HASH);
        throw new HttpError(403, 'Tu cuenta está desactivada. Pide ayuda a un administrador.');
      } else if (row?.source === 'ldap') {
        // Cuenta ya vinculada al directorio: solo se valida contra LDAP.
        user = await loginWithLdap(row.username, body.password, req);
      } else if (row) {
        if (row.password_hash && (await verifyPasswordAsync(body.password, row.password_hash))) {
          user = store.getUserById(row.id);
        }
      } else if (config.ldap.enabled) {
        // Sin cuenta local: se intenta el alta implícita vía LDAP.
        user = await loginWithLdap(body.username, body.password, req);
        if (!user) await verifyPasswordAsync(body.password, DUMMY_HASH);
      } else {
        await verifyPasswordAsync(body.password, DUMMY_HASH);
      }

      if (!user) {
        const fail = store.recordLoginFailure(body.username, config.loginMaxFails, config.loginLockMinutes);
        store.audit({
          event: 'login_fail',
          actorUsername: body.username,
          ip: req.ip,
          userAgent: req.headers['user-agent'] ?? null,
          detail: `fallo ${fail.fails}/${config.loginMaxFails}`,
        });
        if (fail.lockedUntil) {
          store.audit({
            event: 'account_locked',
            actorUsername: body.username,
            ip: req.ip,
            userAgent: req.headers['user-agent'] ?? null,
            detail: `bloqueada hasta ${fail.lockedUntil}`,
          });
        }
        throw unauthorized('Usuario o contraseña incorrectos');
      }

      const session = createSession(user.id, req.ip, req.headers['user-agent'] ?? null);
      sessionCookie(reply, session.token, session.expiresAt);
      csrfCookie(reply);
      store.touchLogin(user.id);
      store.clearLoginFailures(user.username);
      if (store.loginKey(user.username) !== store.loginKey(body.username)) {
        store.clearLoginFailures(body.username);
      }
      store.audit({
        event: 'login_ok',
        actorUserId: user.id,
        actorUsername: user.username,
        ip: req.ip,
        userAgent: req.headers['user-agent'] ?? null,
      });

      return { user };
    }
  );

  app.post('/api/auth/logout', { preHandler: authenticate }, async (req, reply) => {
    store.audit({
      event: 'logout',
      actorUserId: req.auth!.user.id,
      actorUsername: req.auth!.user.username,
      ip: req.ip,
      userAgent: req.headers['user-agent'] ?? null,
    });
    destroySession(req.auth!.sessionId);
    clearSessionCookie(reply);
    return { ok: true };
  });

  app.get('/api/me', { preHandler: authenticate }, async (req) => {
    return { user: req.auth!.user };
  });

  app.post('/api/me/password', { preHandler: authenticate }, async (req) => {
    const body = z
      .object({ currentPassword: z.string().min(1).max(200), newPassword: passwordSchema })
      .parse(req.body ?? {});

    const row = store.findUserByUsername(req.auth!.user.username);
    if (row?.source === 'ldap') {
      throw badRequest('La contraseña se gestiona en el directorio LDAP');
    }
    if (!row || !(await verifyPasswordAsync(body.currentPassword, row.password_hash))) {
      throw badRequest('La contraseña actual no es correcta');
    }
    if (body.currentPassword === body.newPassword) {
      throw badRequest('La nueva contraseña debe ser diferente');
    }

    store.setPassword(row.id, await hashPasswordAsync(body.newPassword));
    store.deleteUserSessions(row.id, req.auth!.sessionId);
    store.audit({
      event: 'password_changed',
      actorUserId: row.id,
      actorUsername: row.username,
      targetUserId: row.id,
      targetUsername: row.username,
      ip: req.ip,
      userAgent: req.headers['user-agent'] ?? null,
    });
    return { ok: true };
  });

  app.get('/api/health', async () => {
    const version = await ollamaVersion();
    return { ok: true, ollama: version ? 'online' : 'offline', version };
  });
}
