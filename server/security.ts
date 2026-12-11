import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { csrfValid, resolveSession, sameOrigin } from './auth.ts';
import { SESSION_COOKIE } from './config.ts';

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

  const ctx = resolveSession(req.cookies?.[SESSION_COOKIE]);
  if (!ctx) {
    await reply.code(401).send({ error: 'No autenticado' });
    return;
  }
  req.auth = ctx;
}

export async function requireAdmin(req: FastifyRequest, reply: FastifyReply): Promise<void> {
  await authenticate(req, reply);
  if (reply.sent) return;
  if (req.auth?.user.role !== 'admin') {
    await reply.code(403).send({ error: 'Se requiere rol de administrador' });
  }
}
