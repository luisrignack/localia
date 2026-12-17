import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { csrfCookie, csrfValid, resolveSession, sameOrigin, sessionCookie } from './auth.ts';
import { CSRF_COOKIE, SESSION_COOKIE } from './config.ts';
import * as store from './store.ts';

export function securityPlugin(app: FastifyInstance): void {
  app.decorateRequest('auth', null);

  app.addHook('onRequest', async (req: FastifyRequest, reply: FastifyReply) => {
    if (!req.url.startsWith('/api/')) return;
    if (!sameOrigin(req)) {
      return reply.code(403).send({ error: 'Origen no permitido' });
    }
    if (!csrfValid(req)) {
      return reply.code(403).send({ error: 'Token CSRF ausente o inválido' });
    }
  });
}

export async function authenticate(req: FastifyRequest, reply: FastifyReply): Promise<void> {
  if (req.auth) return;

  const token = req.cookies?.[SESSION_COOKIE];
  const ctx = resolveSession(token);
  if (!ctx) {
    await reply.code(401).send({ error: 'No autenticado' });
    return;
  }

  // La sesión se renovó en la base de datos: reemite las cookies para que el
  // navegador no la descarte antes de que caduque el servidor.
  if (ctx.renewedUntil && token) {
    sessionCookie(reply, token, ctx.renewedUntil);
    const csrf = req.cookies?.[CSRF_COOKIE];
    if (csrf) csrfCookie(reply, csrf);
  }

  req.auth = ctx;
}

export async function requireAdmin(req: FastifyRequest, reply: FastifyReply): Promise<void> {
  await authenticate(req, reply);
  if (reply.sent) return;
  if (req.auth?.user.role !== 'admin') {
    await reply.code(403).send({ error: 'Se requiere rol de administrador' });
    return;
  }
  if (store.getAdminMfaRequired() && !req.auth.user.mfaEnabled) {
    await reply
      .code(403)
      .send({ error: 'El doble factor está activado: vuelve a iniciar sesión y enrola TOTP' });
  }
}
