import type { FastifyInstance } from 'fastify';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { config } from '../config.ts';
import { notFound } from '../errors.ts';
import { authenticate } from '../security.ts';
import { tokenHash } from '../auth.ts';
import * as store from '../store.ts';
import { isImageKind } from '../documents/extract.ts';
import { toClientAttachment, IMAGE_MIME } from './attachments.ts';
import { idSchema, owned, paramsSchema, shareTokenSchema } from './conversation-helpers.ts';

export async function sharedRoutes(app: FastifyInstance): Promise<void> {
  /* ------------------------- enlaces públicos ------------------------- */

  // Crea un enlace público nuevo. El token en texto plano se devuelve una sola
  // vez; en la base solo queda su hash y su vencimiento (30 días por defecto).
  // Si ya había un enlace activo, se crea uno nuevo y el anterior deja de valer.
  app.post('/api/conversations/:id/share', { preHandler: authenticate }, async (req) => {
    const { id } = paramsSchema.parse(req.params);
    owned(id, req.auth!.user.id);
    const token = randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + config.shareDays * 86_400_000).toISOString();
    const updated = store.setConversationShareToken(
      id,
      req.auth!.user.id,
      tokenHash(token),
      expiresAt,
    );
    if (!updated) throw notFound('Conversación no encontrada');
    store.audit({
      event: 'share_created',
      actorUserId: req.auth!.user.id,
      actorUsername: req.auth!.user.username,
      ip: req.ip,
      userAgent: req.headers['user-agent'] ?? null,
      detail: `conversación ${id} hasta ${expiresAt}`,
    });
    // Al cliente se le devuelve el token plano una sola vez; a partir de ahí
    // el campo shareToken lleva solo el hash y sirve como marca de "compartido".
    return { token, conversation: updated };
  });

  // Revoca el enlace público: las visitas posteriores reciben 404.
  app.delete('/api/conversations/:id/share', { preHandler: authenticate }, async (req) => {
    const { id } = paramsSchema.parse(req.params);
    owned(id, req.auth!.user.id);
    const conversation = store.setConversationShareToken(id, req.auth!.user.id, null, null);
    if (!conversation) throw notFound('Conversación no encontrada');
    store.audit({
      event: 'share_revoked',
      actorUserId: req.auth!.user.id,
      actorUsername: req.auth!.user.username,
      ip: req.ip,
      userAgent: req.headers['user-agent'] ?? null,
      detail: `conversación ${id}`,
    });
    return { conversation };
  });

  // Lectura pública del enlace compartido. Sin autenticación: el token es la credencial.
  // Se busca por hash; si venció, getConversationByShareTokenHash lo borra y da 404.
  app.get('/api/shared/:token', async (req, reply) => {
    const { token } = z.object({ token: shareTokenSchema }).parse(req.params);
    const conversation = store.getConversationByShareTokenHash(tokenHash(token));
    if (!conversation) throw notFound('Enlace no válido, vencido o revocado');
    store.audit({
      event: 'share_access',
      ip: req.ip,
      userAgent: req.headers['user-agent'] ?? null,
      detail: `conversación ${conversation.id}`,
    });

    reply.header('cache-control', 'no-store');
    reply.header('x-robots-tag', 'noindex, nofollow');

    // Las imágenes no pueden apuntar al endpoint privado: se enlazan al token
    // público, que solo sirve adjuntos de esta conversación.
    const attachments = new Map<string, ReturnType<typeof toClientAttachment>[]>();
    for (const row of store.listAttachments(conversation.id)) {
      if (!row.messageId) continue;
      const client = toClientAttachment(row);
      const list = attachments.get(row.messageId) ?? [];
      list.push({
        ...client,
        url: client.url ? `/api/shared/${token}/attachments/${row.id}/content` : null,
      });
      attachments.set(row.messageId, list);
    }

    return {
      conversation: {
        title: conversation.title,
        model: conversation.model,
        createdAt: conversation.createdAt,
        updatedAt: conversation.updatedAt,
      },
      messages: store.listMessages(conversation.id).map((message) => ({
        id: message.id,
        role: message.role,
        content: message.content,
        thinking: message.thinking,
        model: message.model,
        stopped: message.stopped,
        createdAt: message.createdAt,
        seq: message.seq,
        attachments: attachments.get(message.id) ?? [],
      })),
    };
  });

  // Imagen de una conversación compartida. El token del enlace es la
  // credencial y el adjunto debe pertenecer a esa misma conversación.
  app.get('/api/shared/:token/attachments/:id/content', async (req, reply) => {
    const { token, id } = z.object({ token: shareTokenSchema, id: idSchema }).parse(req.params);
    const conversation = store.getConversationByShareTokenHash(tokenHash(token));
    if (!conversation) throw notFound('Enlace no válido, vencido o revocado');

    const row = store.getAttachmentForConversation(id, conversation.id);
    if (!row || !row.imageData || !isImageKind(row.kind)) throw notFound('Archivo no encontrado');

    reply.header('content-type', IMAGE_MIME[row.kind] ?? 'application/octet-stream');
    reply.header('cache-control', 'private, no-store');
    reply.header('x-robots-tag', 'noindex, nofollow');
    return row.imageData;
  });
}
