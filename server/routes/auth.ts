import { randomBytes, timingSafeEqual } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { config, CSRF_COOKIE, MFA_COOKIE, SESSION_COOKIE } from '../config.ts';
import {
  clearMfaCookie,
  clearSessionCookie,
  createSession,
  csrfCookie,
  destroySession,
  hashPassword,
  hashPasswordAsync,
  mfaCookie,
  resolveSession,
  sessionCookie,
  tokenHash,
  verifyPasswordAsync,
} from '../auth.ts';
import { authenticate } from '../security.ts';
import * as store from '../store.ts';
import { tx } from '../db.ts';
import { badRequest, conflict, HttpError, unauthorized } from '../errors.ts';
import { ollamaVersion } from '../ollama.ts';
import { authenticateLdap, LdapUnavailableError } from '../ldap.ts';
import { buildOtpauthUrl, generateTotpSecret, verifyTotpCode } from '../mfa.ts';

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

const MAX_MFA_ATTEMPTS = 5;

const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

function isLoopback(ip: string | undefined): boolean {
  return Boolean(ip && LOOPBACK.has(ip));
}

/** Comparación en tiempo constante para el token de instalación. */
function sameSetupToken(provided: unknown, expected: string): boolean {
  if (typeof provided !== 'string' || !expected) return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Login contra el directorio. Devuelve null si las credenciales no son
 * válidas y un 503 si el directorio no responde o está mal configurado.
 */
async function loginWithLdap(username: string, password: string) {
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

/** Crea un desafío MFA de corta vida y emite la cookie HttpOnly asociada. */
function issueMfaChallenge(user: store.PublicUser, reply: import('fastify').FastifyReply) {
  const secret = store.getTotpSecretById(user.id);
  // Los administradores sin TOTP deben enrolarlo antes de obtener sesión.
  const purpose: 'enroll' | 'verify' = secret ? 'verify' : 'enroll';
  const pendingSecret = purpose === 'enroll' ? generateTotpSecret() : null;
  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + config.mfaChallengeMinutes * 60_000).toISOString();
  store.createMfaChallenge({
    id: tokenHash(token),
    userId: user.id,
    purpose,
    secret: pendingSecret,
    expiresAt,
  });
  mfaCookie(reply, token, expiresAt);
  return { mfaRequired: true, setupRequired: purpose === 'enroll' };
}

function completeLogin(
  req: import('fastify').FastifyRequest,
  reply: import('fastify').FastifyReply,
  user: store.PublicUser,
  detail?: string,
) {
  const session = createSession(user.id, req.ip, req.headers['user-agent'] ?? null);
  sessionCookie(reply, session.token, session.expiresAt);
  csrfCookie(reply);
  clearMfaCookie(reply);
  store.touchLogin(user.id);
  store.clearLoginFailures(user.username, req.ip ?? '');
  store.audit({
    event: 'login_ok',
    actorUserId: user.id,
    actorUsername: user.username,
    ip: req.ip,
    userAgent: req.headers['user-agent'] ?? null,
    detail: detail ?? null,
  });
  return { user: store.getUserById(user.id) ?? user };
}

export default async function authRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/status', async (req, reply) => {
    if (!req.cookies?.[CSRF_COOKIE]) csrfCookie(reply);

    const sessionToken = req.cookies?.[SESSION_COOKIE];
    const session = sessionToken ? resolveSession(sessionToken) : null;

    // Sin sesión solo se devuelve el estado mínimo: ni versión, ni estado de
    // Ollama, ni si la instalación está a la espera del primer administrador.
    if (!session) return { ok: true };

    if (session.renewedUntil && sessionToken) {
      sessionCookie(reply, sessionToken, session.renewedUntil);
      const csrf = req.cookies?.[CSRF_COOKIE];
      if (csrf) csrfCookie(reply, csrf);
    }

    return {
      ok: true,
      setupRequired: false,
      authenticated: true,
      user: session.user,
      appName: config.appName,
      version: await ollamaVersion(),
    };
  });

  app.post(
    '/api/setup',
    { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } },
    async (req, reply) => {
      // El alta inicial es la única ruta que crea un administrador sin sesión.
      // Con SETUP_TOKEN se puede completar desde otro equipo (por ejemplo, a
      // través de Nginx); sin él, solo se acepta desde localhost.
      if (config.setupToken) {
        if (!sameSetupToken(req.headers['x-setup-token'], config.setupToken)) {
          throw unauthorized('Token de instalación ausente o incorrecto');
        }
      } else if (!isLoopback(req.ip)) {
        throw new HttpError(
          403,
          'El alta inicial solo está permitida desde localhost. Define SETUP_TOKEN para hacerlo desde otro equipo.',
        );
      }

      if (store.countUsers() > 0) throw conflict('La aplicación ya está configurada');

      const body = z
        .object({
          username: usernameSchema,
          password: passwordSchema,
          displayName: z.string().trim().max(60).optional(),
        })
        .parse(req.body ?? {});

      // La contraseña se deriva fuera de la transacción para no mantener el
      // bloqueo de escritura de SQLite durante el scrypt. La comprobación de
      // "primer usuario" y el INSERT sí van juntos: dos peticiones simultáneas
      // no pueden crear dos administradores.
      const passwordHash = await hashPasswordAsync(body.password);
      const user = tx(() => {
        if (store.countUsers() > 0) throw conflict('La aplicación ya está configurada');
        try {
          return store.createUser({
            username: body.username,
            displayName: body.displayName || body.username,
            passwordHash,
            role: 'admin',
          });
        } catch (err) {
          if (String(err).includes('UNIQUE')) throw conflict('Ese usuario ya existe');
          throw err;
        }
      });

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

      // El doble factor está activado por defecto: el primer administrador
      // debe enrolar TOTP antes de recibir la cookie de sesión.
      if (store.getAdminMfaRequired()) return issueMfaChallenge(user, reply);
      return completeLogin(req, reply, user);
    },
  );

  app.post(
    '/api/auth/login',
    { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } },
    async (req, reply) => {
      const body = z
        .object({
          username: z.string().trim().min(1).max(64),
          password: z.string().min(1).max(200),
        })
        .parse(req.body ?? {});

      // Bloqueo tras LOGIN_MAX_FAILS fallos (3 por defecto) durante
      // LOGIN_LOCK_MINUTES minutos. La clave combina usuario e IP para que un
      // tercero no pueda bloquear la cuenta de otro desde otra dirección. Se
      // comprueba antes de pedir la contraseña y también para cuentas LDAP:
      // el bloqueo es local, no del directorio.
      const lockedMs = store.loginLockRemainingMs(body.username, req.ip ?? '');
      if (lockedMs > 0) {
        store.audit({
          event: 'login_blocked',
          actorUsername: body.username,
          targetUsername: body.username,
          ip: req.ip,
          userAgent: req.headers['user-agent'] ?? null,
          detail: `quedan ${Math.ceil(lockedMs / 60000)} min`,
        });
        const minutes = Math.max(1, Math.ceil(lockedMs / 60000));
        throw new HttpError(
          429,
          `Cuenta bloqueada por intentos fallidos. Inténtalo de nuevo en ${minutes} min o pide a un administrador que la desbloquee.`,
        );
      }

      const row = store.findUserByUsername(body.username);
      let user: store.PublicUser | null = null;

      if (row?.disabled_at) {
        // Cuenta desactivada: se valida la contraseña igual que en una cuenta
        // normal (o contra el hash dummy) y se responde el mismo error genérico
        // que a unas credenciales incorrectas. El motivo solo queda en auditoría.
        if (row.source === 'local' && row.password_hash) {
          await verifyPasswordAsync(body.password, row.password_hash);
        } else {
          await verifyPasswordAsync(body.password, DUMMY_HASH);
        }
        store.audit({
          event: 'login_fail',
          actorUsername: body.username,
          targetUsername: row.username,
          ip: req.ip,
          userAgent: req.headers['user-agent'] ?? null,
          detail: 'cuenta desactivada',
        });
        throw unauthorized('Usuario o contraseña incorrectos');
      } else if (row?.source === 'ldap') {
        // Cuenta ya vinculada al directorio: solo se valida contra LDAP.
        user = await loginWithLdap(row.username, body.password);
      } else if (row) {
        if (row.password_hash && (await verifyPasswordAsync(body.password, row.password_hash))) {
          user = store.getUserById(row.id);
        }
      } else if (config.ldap.enabled) {
        // Sin cuenta local: se intenta el alta implícita vía LDAP.
        user = await loginWithLdap(body.username, body.password);
        if (!user) await verifyPasswordAsync(body.password, DUMMY_HASH);
      } else {
        await verifyPasswordAsync(body.password, DUMMY_HASH);
      }

      if (!user) {
        const fail = store.recordLoginFailure(
          body.username,
          config.loginMaxFails,
          config.loginLockMinutes,
          req.ip ?? '',
        );
        store.audit({
          event: 'login_fail',
          actorUsername: body.username,
          targetUsername: body.username,
          ip: req.ip,
          userAgent: req.headers['user-agent'] ?? null,
          detail: `fallo ${fail.fails}/${config.loginMaxFails}`,
        });
        if (fail.lockedUntil) {
          store.audit({
            event: 'account_locked',
            actorUsername: body.username,
            targetUsername: body.username,
            ip: req.ip,
            userAgent: req.headers['user-agent'] ?? null,
            detail: `bloqueada hasta ${fail.lockedUntil}`,
          });
        }
        throw unauthorized('Usuario o contraseña incorrectos');
      }

      store.clearLoginFailures(user.username, req.ip ?? '');
      if (store.loginKey(user.username) !== store.loginKey(body.username)) {
        store.clearLoginFailures(body.username, req.ip ?? '');
      }

      if (user.role === 'admin' && store.getAdminMfaRequired()) {
        return issueMfaChallenge(user, reply);
      }

      return completeLogin(req, reply, user);
    },
  );

  // Devuelve el secreto y la URI otpauth solo durante un enrolamiento
  // pendiente (tras validar contraseña), nunca de una cuenta ya enrolada.
  app.post('/api/auth/mfa/setup', async (req, reply) => {
    const token = req.cookies?.[MFA_COOKIE];
    if (!token) throw unauthorized('Desafío MFA no encontrado. Vuelve a iniciar sesión.');
    const challenge = store.getMfaChallenge(tokenHash(token));
    if (!challenge || challenge.purpose !== 'enroll' || !challenge.secret) {
      if (challenge) store.deleteMfaChallenge(challenge.id);
      clearMfaCookie(reply);
      throw unauthorized('Desafío MFA no válido. Vuelve a iniciar sesión.');
    }
    if (new Date(challenge.expiresAt).getTime() <= Date.now()) {
      store.deleteMfaChallenge(challenge.id);
      clearMfaCookie(reply);
      throw unauthorized('El desafío MFA expiró. Vuelve a iniciar sesión.');
    }
    const user = store.getUserById(challenge.userId);
    if (!user || user.disabled || user.role !== 'admin') {
      store.deleteMfaChallenge(challenge.id);
      clearMfaCookie(reply);
      throw unauthorized('Desafío MFA no válido. Vuelve a iniciar sesión.');
    }

    return {
      secret: challenge.secret,
      otpauthUrl: buildOtpauthUrl({
        secret: challenge.secret,
        accountName: user.username,
        issuer: config.appName,
      }),
    };
  });

  app.post(
    '/api/auth/mfa/verify',
    { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } },
    async (req, reply) => {
      const token = req.cookies?.[MFA_COOKIE];
      if (!token) throw unauthorized('Desafío MFA no encontrado. Vuelve a iniciar sesión.');
      const challenge = store.getMfaChallenge(tokenHash(token));
      if (!challenge) {
        clearMfaCookie(reply);
        throw unauthorized('Desafío MFA no válido. Vuelve a iniciar sesión.');
      }
      if (new Date(challenge.expiresAt).getTime() <= Date.now()) {
        store.deleteMfaChallenge(challenge.id);
        clearMfaCookie(reply);
        throw unauthorized('El desafío MFA expiró. Vuelve a iniciar sesión.');
      }

      const body = z
        .object({
          code: z
            .string()
            .trim()
            .regex(/^\d{6}$/, 'El código debe tener 6 dígitos'),
        })
        .parse(req.body ?? {});

      const user = store.getUserById(challenge.userId);
      if (!user || user.disabled) {
        store.deleteMfaChallenge(challenge.id);
        clearMfaCookie(reply);
        throw unauthorized('Usuario o contraseña incorrectos');
      }

      const secret =
        challenge.purpose === 'enroll' ? challenge.secret : store.getTotpSecretById(user.id);
      if (!secret) {
        store.deleteMfaChallenge(challenge.id);
        clearMfaCookie(reply);
        throw unauthorized('Desafío MFA no válido. Vuelve a iniciar sesión.');
      }

      // En verify se rechazan pasos ya usados; en enroll el secreto es nuevo,
      // pero también se guarda el primer paso aceptado para impedir reutilizarlo
      // en el siguiente inicio de sesión.
      const lastStep = challenge.purpose === 'verify' ? store.getLastTotpStep(user.id) : null;
      const step = verifyTotpCode(secret, body.code, Date.now(), lastStep);
      if (step === null) {
        const attempts = store.incrementMfaChallengeAttempts(challenge.id);
        store.audit({
          event: 'mfa_failed',
          actorUserId: user.id,
          actorUsername: user.username,
          targetUserId: user.id,
          targetUsername: user.username,
          ip: req.ip,
          userAgent: req.headers['user-agent'] ?? null,
          detail: `intento ${attempts}/${MAX_MFA_ATTEMPTS}`,
        });
        if (attempts >= MAX_MFA_ATTEMPTS) {
          store.deleteMfaChallenge(challenge.id);
          clearMfaCookie(reply);
          throw unauthorized('Demasiados intentos de verificación. Vuelve a iniciar sesión.');
        }
        throw unauthorized('Código de verificación incorrecto');
      }

      if (challenge.purpose === 'enroll') {
        store.setTotpSecret(user.id, secret, step);
        store.audit({
          event: 'mfa_enabled',
          actorUserId: user.id,
          actorUsername: user.username,
          targetUserId: user.id,
          targetUsername: user.username,
          ip: req.ip,
          userAgent: req.headers['user-agent'] ?? null,
        });
      } else {
        // Consumo atómico del paso: si otra petición simultánea ya lo usó, se
        // trata como código incorrecto.
        if (!store.consumeTotpStep(user.id, step)) {
          const attempts = store.incrementMfaChallengeAttempts(challenge.id);
          store.audit({
            event: 'mfa_failed',
            actorUserId: user.id,
            actorUsername: user.username,
            targetUserId: user.id,
            targetUsername: user.username,
            ip: req.ip,
            userAgent: req.headers['user-agent'] ?? null,
            detail: `código reutilizado (${attempts}/${MAX_MFA_ATTEMPTS})`,
          });
          if (attempts >= MAX_MFA_ATTEMPTS) {
            store.deleteMfaChallenge(challenge.id);
            clearMfaCookie(reply);
            throw unauthorized('Demasiados intentos de verificación. Vuelve a iniciar sesión.');
          }
          throw unauthorized('Código de verificación incorrecto o ya utilizado');
        }
        store.audit({
          event: 'mfa_verified',
          actorUserId: user.id,
          actorUsername: user.username,
          targetUserId: user.id,
          targetUsername: user.username,
          ip: req.ip,
          userAgent: req.headers['user-agent'] ?? null,
        });
      }

      store.deleteMfaChallenge(challenge.id);
      return completeLogin(req, reply, user, 'mfa');
    },
  );

  app.post('/api/auth/logout', { preHandler: authenticate }, async (req, reply) => {
    store.audit({
      event: 'logout',
      actorUserId: req.auth!.user.id,
      actorUsername: req.auth!.user.username,
      ip: req.ip,
      userAgent: req.headers['user-agent'] ?? null,
    });
    store.deleteMfaChallengesForUser(req.auth!.user.id);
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
    // Mínimo para monitorización: sin versión ni estado de Ollama.
    return { ok: true };
  });
}
