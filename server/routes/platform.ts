import type { FastifyInstance } from 'fastify';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { authenticate, requireAdmin } from '../security.ts';
import { tokenHash } from '../auth.ts';
import * as store from '../store.ts';
import { notFound } from '../errors.ts';
import { API_TOKEN_SCOPES } from '../repo/types.ts';

const scopeSchema = z.enum(API_TOKEN_SCOPES as [store.ApiTokenScope, ...store.ApiTokenScope[]]);
const tokenSchema = z.object({
  name: z.string().trim().min(1).max(60),
  scopes: z.array(scopeSchema).min(1).max(API_TOKEN_SCOPES.length).optional(),
  expiresInDays: z.number().int().min(1).max(365).optional(),
});
const rotateSchema = z.object({
  expiresInDays: z.number().int().min(1).max(365).optional(),
});
const idSchema = z.object({ id: z.string().min(8).max(64) });

function expiryFromDays(days: number): string {
  return new Date(Date.now() + days * 86_400_000).toISOString();
}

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
    const body = tokenSchema.parse(req.body ?? {});
    const scopes = body.scopes ? [...new Set(body.scopes)] : [...store.API_TOKEN_DEFAULT_SCOPES];
    const days = body.expiresInDays ?? store.API_TOKEN_DEFAULT_DAYS;
    const token = `localia_${randomBytes(32).toString('base64url')}`;
    const record = store.createApiToken(req.auth!.user.id, body.name, tokenHash(token), {
      scopes,
      expiresAt: expiryFromDays(days),
    });
    store.audit({
      event: 'api_token_created',
      actorUserId: req.auth!.user.id,
      actorUsername: req.auth!.user.username,
      ip: req.ip,
      userAgent: req.headers['user-agent'] ?? null,
      detail: `${body.name} (${scopes.join(', ')}; ${days} días)`,
    });
    reply.code(201);
    // El token en claro solo se muestra una vez.
    return { token, apiToken: record };
  });

  // Rota el secreto de un token conservando nombre y alcances, con nueva
  // caducidad. El token anterior deja de funcionar de inmediato.
  app.post('/api/me/api-tokens/:id/rotate', { preHandler: authenticate }, async (req, reply) => {
    const { id } = idSchema.parse(req.params);
    const body = rotateSchema.parse(req.body ?? {});
    const days = body.expiresInDays ?? store.API_TOKEN_DEFAULT_DAYS;
    const token = `localia_${randomBytes(32).toString('base64url')}`;
    const record = store.rotateApiToken(
      id,
      req.auth!.user.id,
      tokenHash(token),
      expiryFromDays(days),
    );
    if (!record) throw notFound('Token no encontrado');
    store.audit({
      event: 'api_token_rotated',
      actorUserId: req.auth!.user.id,
      actorUsername: req.auth!.user.username,
      ip: req.ip,
      userAgent: req.headers['user-agent'] ?? null,
      detail: `${record.name} (${days} días)`,
    });
    reply.code(200);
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
