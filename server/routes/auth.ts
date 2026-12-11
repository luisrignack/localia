import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { config, CSRF_COOKIE, SESSION_COOKIE } from '../config.ts';
import {
  clearSessionCookie,
  createSession,
  csrfCookie,
  destroySession,
  hashPassword,
  resolveSession,
  sessionCookie,
  verifyPassword,
} from '../auth.ts';
import { authenticate } from '../security.ts';
import * as store from '../store.ts';
import { badRequest, conflict, unauthorized } from '../errors.ts';
import { ollamaVersion } from '../ollama.ts';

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

export default async function authRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/status', async (req, reply) => {
    if (!req.cookies?.[CSRF_COOKIE]) csrfCookie(reply);

    const setupRequired = store.countUsers() === 0;
    const user = setupRequired ? null : (resolveSession(req.cookies?.[SESSION_COOKIE])?.user ?? null);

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
        passwordHash: hashPassword(body.password),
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

    return { user };
  });

  app.post(
    '/api/auth/login',
    { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } },
    async (req, reply) => {
      const body = z
        .object({ username: z.string().trim().min(1).max(64), password: z.string().min(1).max(200) })
        .parse(req.body ?? {});

      const row = store.findUserByUsername(body.username);
      const valid = verifyPassword(body.password, row?.password_hash ?? DUMMY_HASH);
      if (!row || !valid) throw unauthorized('Usuario o contraseña incorrectos');

      const session = createSession(row.id, req.ip, req.headers['user-agent'] ?? null);
      sessionCookie(reply, session.token, session.expiresAt);
      csrfCookie(reply);
      store.touchLogin(row.id);

      return { user: store.getUserById(row.id)! };
    }
  );

  app.post('/api/auth/logout', { preHandler: authenticate }, async (req, reply) => {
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
    if (!row || !verifyPassword(body.currentPassword, row.password_hash)) {
      throw badRequest('La contraseña actual no es correcta');
    }
    if (body.currentPassword === body.newPassword) {
      throw badRequest('La nueva contraseña debe ser diferente');
    }

    store.setPassword(row.id, hashPassword(body.newPassword));
    store.deleteUserSessions(row.id, req.auth!.sessionId);
    return { ok: true };
  });

  app.get('/api/health', async () => {
    const version = await ollamaVersion();
    return { ok: true, ollama: version ? 'online' : 'offline', version };
  });
}
