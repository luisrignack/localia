import type { FastifyInstance } from 'fastify';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { authenticate, requireAdmin } from '../security.ts';
import { tokenHash } from '../auth.ts';
import * as store from '../store.ts';
import { notFound } from '../errors.ts';

const tokenSchema = z.object({ name: z.string().trim().min(1).max(60) });
const idSchema = z.object({ id: z.string().min(8).max(64) });

export default async function platformRoutes(app: FastifyInstance): Promise<void> {
  // Resumen de consumo agregado de los mensajes del asistente. Solo admin.
  app.get('/api/admin/usage', { preHandler: requireAdmin }, async () => {
    return { usage: store.getUsageSummary() };
  });

  // Tokens personales para la API compatible con OpenAI.
  app.get('/api/me/api-tokens', { preHandler: authenticate }, async (req) => {
    return { tokens: store.listApiTokens(req.auth!.user.id) };
  });

  app.post('/api/me/api-tokens', { preHandler: authenticate }, async (req, reply) => {
    const { name } = tokenSchema.parse(req.body ?? {});
    const token = `localia_${randomBytes(32).toString('base64url')}`;
    const record = store.createApiToken(req.auth!.user.id, name, tokenHash(token));
    store.audit({
      event: 'api_token_created',
      actorUserId: req.auth!.user.id,
      actorUsername: req.auth!.user.username,
      ip: req.ip,
      userAgent: req.headers['user-agent'] ?? null,
      detail: name,
    });
    reply.code(201);
    // El token en claro solo se muestra una vez.
    return { token, apiToken: record };
  });

  app.delete('/api/me/api-tokens/:id', { preHandler: authenticate }, async (req, reply) => {
    const { id } = idSchema.parse(req.params);
    const removed = store.deleteApiToken(id, req.auth!.user.id);
    if (!removed) throw notFound('Token no encontrado');
    store.audit({
      event: 'api_token_deleted',
      actorUserId: req.auth!.user.id,
      actorUsername: req.auth!.user.username,
      ip: req.ip,
      userAgent: req.headers['user-agent'] ?? null,
    });
    reply.code(204);
  });
}
