import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { authenticate } from '../security.ts';
import * as store from '../store.ts';
import { badRequest, notFound } from '../errors.ts';
import {
  attachmentKindFor,
  extractAttachmentText,
  sniffAttachmentKind,
  MAX_ATTACHMENT_BYTES,
} from '../documents/extract.ts';

const querySchema = z.object({ name: z.string().trim().min(1).max(200) });
const paramsSchema = z.object({ id: z.string().min(8).max(64) });

export interface ClientAttachment {
  id: string;
  filename: string;
  kind: store.AttachmentKind;
  bytes: number;
  chars: number;
  truncated: boolean;
  createdAt: string;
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
  };
}

/** Nombre limpio: sin rutas ni caracteres de control. */
function cleanFilename(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? name;
  return base.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 200) || 'archivo';
}

export default async function attachmentRoutes(app: FastifyInstance): Promise<void> {
  // El archivo viaja tal cual en el cuerpo (application/octet-stream) con el
  // nombre en la consulta: evita una dependencia extra para formularios.
  app.post(
    '/api/attachments',
    { preHandler: authenticate, bodyLimit: MAX_ATTACHMENT_BYTES + 4096 },
    async (req, reply) => {
      const { name } = querySchema.parse(req.query ?? {});
      const filename = cleanFilename(name);

      if (!attachmentKindFor(filename)) {
        throw badRequest('Formato no admitido. Usa .docx, .xlsx, .pdf o .txt');
      }

      const body = req.body;
      if (!Buffer.isBuffer(body)) throw badRequest('El archivo no se recibió correctamente');
      if (body.length === 0) throw badRequest('El archivo está vacío');
      if (body.length > MAX_ATTACHMENT_BYTES) {
        throw badRequest(`El archivo supera ${Math.round(MAX_ATTACHMENT_BYTES / 1024 / 1024)} MB`);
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
          'El contenido del archivo no coincide con su tipo. Solo se aceptan .docx, .xlsx, .pdf o texto real.'
        );
      }

      const extracted = await extractAttachmentText(filename, body);

      const row = store.addAttachment({
        userId: req.auth!.user.id,
        filename,
        kind: extracted.kind,
        bytes: body.length,
        chars: extracted.chars,
        truncated: extracted.truncated,
        text: extracted.text,
      });

      reply.code(201);
      return { attachment: toClientAttachment(row) };
    }
  );

  app.delete('/api/attachments/:id', { preHandler: authenticate }, async (req, reply) => {
    const { id } = paramsSchema.parse(req.params);
    if (!store.deleteAttachment(id, req.auth!.user.id)) throw notFound('Archivo no encontrado');
    reply.code(204);
    return null;
  });
}
