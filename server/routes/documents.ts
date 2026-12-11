import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { authenticate } from '../security.ts';
import * as store from '../store.ts';
import { notFound } from '../errors.ts';
import { readDocumentFile } from '../documents/store.ts';

const MIME: Record<'docx' | 'pptx', string> = {
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
};

const paramsSchema = z.object({ id: z.string().min(8).max(64) });

export default async function documentRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/documents/:id', { preHandler: authenticate }, async (req, reply) => {
    const { id } = paramsSchema.parse(req.params);
    const document = store.getDocumentForUser(id, req.auth!.user.id);
    if (!document) throw notFound('Documento no encontrado');

    const buffer = readDocumentFile(document.id, document.kind);
    if (!buffer) throw notFound('Documento no encontrado');

    reply.header('content-type', MIME[document.kind]);
    reply.header('content-disposition', `attachment; filename="${document.filename}"`);
    reply.header('content-length', String(buffer.length));
    reply.header('cache-control', 'private, no-store');
    return reply.send(buffer);
  });
}
