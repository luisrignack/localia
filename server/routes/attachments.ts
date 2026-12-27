import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { authenticate } from '../security.ts';
import * as store from '../store.ts';
import { badRequest, HttpError, notFound } from '../errors.ts';
import { config } from '../config.ts';
import { checkUserRateLimit } from '../limits.ts';
import { extractAttachmentInWorker } from '../documents/worker.ts';
import {
  attachmentKindFor,
  isImageKind,
  sniffAttachmentKind,
  MAX_ATTACHMENT_BYTES,
  MAX_IMAGE_BYTES,
} from '../documents/extract.ts';

const querySchema = z.object({ name: z.string().trim().min(1).max(200) });
const paramsSchema = z.object({ id: z.string().min(8).max(64) });

export const IMAGE_MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
};

export interface ClientAttachment {
  id: string;
  filename: string;
  kind: store.AttachmentKind;
  bytes: number;
  chars: number;
  truncated: boolean;
  createdAt: string;
  url: string | null;
}

export function toClientAttachment(row: store.AttachmentRecord): ClientAttachment {
  return {
    id: row.id,
    filename: row.filename,
    kind: row.kind,
    bytes: row.bytes,
    chars: row.chars,
    truncated: row.truncated,
    createdAt: row.createdAt,
    url: isImageKind(row.kind) ? `/api/attachments/${row.id}/content` : null,
  };
}

/** Nombre limpio: sin rutas ni caracteres de control. */
function cleanFilename(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? name;
  return (
    base
      .replace(/[\u0000-\u001f\u007f]/g, '')
      .trim()
      .slice(0, 200) || 'archivo'
  );
}

export default async function attachmentRoutes(app: FastifyInstance): Promise<void> {
  // El archivo viaja tal cual en el cuerpo (application/octet-stream) con el
  // nombre en la consulta: evita una dependencia extra para formularios.
  app.post(
    '/api/attachments',
    { preHandler: authenticate, bodyLimit: MAX_ATTACHMENT_BYTES + 4096 },
    async (req, reply) => {
      const userId = req.auth!.user.id;

      const limit = checkUserRateLimit(`attachments:${userId}`, config.attachmentRateLimit, 60_000);
      if (!limit.ok) {
        reply.header('retry-after', String(limit.retryAfterSeconds));
        throw new HttpError(
          429,
          'Demasiadas subidas seguidas. Espera un momento antes de enviar otro archivo.',
        );
      }

      const { name } = querySchema.parse(req.query ?? {});
      const filename = cleanFilename(name);
      const expectedKind = attachmentKindFor(filename);

      if (!expectedKind) {
        const ext = filename.includes('.')
          ? filename.slice(filename.lastIndexOf('.')).toLowerCase()
          : '(sin extensión)';
        throw badRequest(
          `Formato no admitido (${ext}). Usa .docx, .xlsx, .pdf, .txt o una imagen (.png, .jpg, .webp, .gif).`,
        );
      }

      const body = req.body;
      if (!Buffer.isBuffer(body)) throw badRequest('El archivo no se recibió correctamente');
      if (body.length === 0) throw badRequest('El archivo está vacío');

      const maxBytes = isImageKind(expectedKind) ? MAX_IMAGE_BYTES : MAX_ATTACHMENT_BYTES;
      if (body.length > maxBytes) {
        const mb = Math.round(maxBytes / 1024 / 1024);
        throw badRequest(`El archivo supera ${mb} MB`);
      }

      // Validación por contenido: la firma debe coincidir con la extensión.
      if (!sniffAttachmentKind(filename, body)) {
        store.audit({
          event: 'attachment_rejected',
          actorUserId: req.auth!.user.id,
          actorUsername: req.auth!.user.username,
          ip: req.ip,
          userAgent: req.headers['user-agent'] ?? null,
          detail: filename,
        });
        throw badRequest(
          'El contenido del archivo no coincide con su tipo. Solo se aceptan .docx, .xlsx, .pdf, texto real o imágenes (.png, .jpg, .webp, .gif).',
        );
      }

      // Cuota por usuario: se comprueba antes de extraer para no gastar CPU,
      // y de forma atómica al insertar para evitar carreras entre subidas.
      const quotaBytes = config.maxUserStorageMb * 1024 * 1024;
      const usedBytes = store.getUserStorageBytes(userId);
      const quotaError = (used: number) => {
        const usedMb = Math.round((used / (1024 * 1024)) * 10) / 10;
        return new HttpError(
          413,
          `Has alcanzado tu cuota de almacenamiento (${config.maxUserStorageMb} MB; usas ${usedMb} MB). Elimina archivos o conversaciones antiguas antes de subir más.`,
        );
      };
      if (usedBytes + body.length > quotaBytes) throw quotaError(usedBytes);

      if (isImageKind(expectedKind)) {
        const result = store.addAttachmentWithinQuota(
          {
            userId,
            filename,
            kind: expectedKind,
            bytes: body.length,
            chars: 0,
            truncated: false,
            text: '',
            imageData: body,
          },
          quotaBytes,
        );
        if (!result.attachment) throw quotaError(result.usedBytes);
        reply.code(201);
        return { attachment: toClientAttachment(result.attachment) };
      }

      let extracted: Awaited<ReturnType<typeof extractAttachmentInWorker>>;
      try {
        extracted = await extractAttachmentInWorker(filename, body);
      } catch (err) {
        throw badRequest(err instanceof Error ? err.message : 'No se pudo leer el archivo');
      }

      const result = store.addAttachmentWithinQuota(
        {
          userId,
          filename,
          kind: extracted.kind,
          bytes: body.length,
          chars: extracted.chars,
          truncated: extracted.truncated,
          text: extracted.text,
        },
        quotaBytes,
      );
      if (!result.attachment) throw quotaError(result.usedBytes);

      reply.code(201);
      return { attachment: toClientAttachment(result.attachment) };
    },
  );

  // Sirve la imagen solo a su dueño autenticado.
  app.get('/api/attachments/:id/content', { preHandler: authenticate }, async (req, reply) => {
    const { id } = paramsSchema.parse(req.params);
    const row = store.getAttachmentForUser(id, req.auth!.user.id);
    if (!row || !row.imageData || !isImageKind(row.kind)) throw notFound('Archivo no encontrado');

    reply.header('content-type', IMAGE_MIME[row.kind] ?? 'application/octet-stream');
    reply.header('cache-control', 'private, no-store');
    return row.imageData;
  });

  app.delete('/api/attachments/:id', { preHandler: authenticate }, async (req, reply) => {
    const { id } = paramsSchema.parse(req.params);
    if (!store.deleteAttachment(id, req.auth!.user.id)) throw notFound('Archivo no encontrado');
    reply.code(204);
    return null;
  });
}
