import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { config } from '../config.ts';
import { authenticate } from '../security.ts';
import * as store from '../store.ts';
import { badRequest, notFound, HttpError } from '../errors.ts';
import { chatStream, isAllowedModel, listModels, unloadModel, type ChatChunk } from '../ollama.ts';
import { detectDocumentKind, documentInstruction, type DocumentKind } from '../documents/kind.ts';
import { buildDocx, docxTitle } from '../documents/docx.ts';
import { buildPptx, pptxTitle } from '../documents/pptx.ts';
import { removeDocumentFiles, saveDocument, toClientDocument } from '../documents/store.ts';

const idSchema = z.string().min(8).max(64);

const paramsSchema = z.object({ id: idSchema });

const createSchema = z.object({
  model: z.string().min(1).max(200),
  systemPrompt: z.string().max(8000).optional(),
  temperature: z.number().min(0).max(2).optional(),
  numCtx: z.number().int().min(512).max(131072).optional(),
});

const updateSchema = z.object({
  title: z.string().trim().max(200).optional(),
  model: z.string().min(1).max(200).optional(),
  systemPrompt: z.string().max(8000).optional(),
  temperature: z.number().min(0).max(2).optional(),
  numCtx: z.number().int().min(512).max(131072).optional(),
  pinned: z.boolean().optional(),
});

const messageSchema = z.object({
  content: z.string().max(100_000).optional(),
  regenerate: z.boolean().optional(),
  document: z.enum(['docx', 'pptx']).optional(),
});

const messageDocumentSchema = z.object({ kind: z.enum(['docx', 'pptx']) });

const activeStreams = new Set<string>();

// Modelos con generaciones en curso: no se descargan mientras se estén usando.
const activeModels = new Map<string, number>();

// Descargas aplazadas: se cambiaron de modelo mientras generaban.
const pendingUnloads = new Set<string>();

function modelInUse(model: string): boolean {
  return (activeModels.get(model) ?? 0) > 0;
}

function modelStarted(model: string): void {
  activeModels.set(model, (activeModels.get(model) ?? 0) + 1);
}

function modelFinished(model: string): void {
  const left = (activeModels.get(model) ?? 1) - 1;
  if (left > 0) {
    activeModels.set(model, left);
    return;
  }
  activeModels.delete(model);
  // Si se cambió de modelo mientras generaba, se descarga ahora.
  if (pendingUnloads.delete(model)) void unloadModel(model);
}

function deriveTitle(text: string): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return 'Nueva conversación';
  return clean.length > 70 ? `${clean.slice(0, 70).trimEnd()}…` : clean;
}

function owned(id: string, userId: string): store.Conversation {
  const conversation = store.getConversation(id, userId);
  if (!conversation) throw notFound('Conversación no encontrada');
  return conversation;
}

function sseHeaders(reply: FastifyReply): void {
  reply.hijack();
  reply.raw.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  reply.raw.flushHeaders?.();
}

function makeSender(raw: import('node:http').ServerResponse) {
  return (event: string, data: unknown): void => {
    if (raw.writableEnded || raw.destroyed) return;
    try {
      raw.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    } catch {
      /* el cliente ya cerró */
    }
  };
}

const CHARS_PER_TOKEN = 4;

/** Conserva los mensajes más recientes que caben en la ventana de contexto. */
export function fitToContext<T extends { content: string }>(messages: T[], numCtx: number): T[] {
  const budget = Math.max(1024, Math.floor(numCtx * 0.9));
  let used = 0;
  const kept: T[] = [];

  for (let i = messages.length - 1; i >= 0; i--) {
    const approx = Math.ceil(messages[i].content.length / CHARS_PER_TOKEN) + 8;
    if (kept.length > 0 && used + approx > budget) break;
    used += approx;
    kept.unshift(messages[i]);
  }
  return kept;
}

function pickStats(chunk: ChatChunk): Record<string, unknown> {
  return {
    doneReason: chunk.done_reason ?? null,
    totalDuration: chunk.total_duration ?? null,
    loadDuration: chunk.load_duration ?? null,
    promptEvalCount: chunk.prompt_eval_count ?? null,
    promptEvalDuration: chunk.prompt_eval_duration ?? null,
    evalCount: chunk.eval_count ?? null,
    evalDuration: chunk.eval_duration ?? null,
  };
}

export default async function conversationRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/conversations', { preHandler: authenticate }, async (req) => {
    const query = z
      .object({ q: z.string().trim().max(120).optional() })
      .parse(req.query ?? {});
    return { conversations: store.listConversations(req.auth!.user.id, query.q ?? '') };
  });

  app.post('/api/conversations', { preHandler: authenticate }, async (req, reply) => {
    const body = createSchema.parse(req.body ?? {});
    if (!isAllowedModel(body.model)) throw badRequest('Modelo no permitido');

    const conversation = store.createConversation({
      userId: req.auth!.user.id,
      model: body.model,
      systemPrompt: body.systemPrompt ?? '',
      temperature: body.temperature ?? 0.8,
      numCtx: body.numCtx ?? 8192,
    });
    reply.code(201);
    return { conversation };
  });

  app.get('/api/conversations/:id', { preHandler: authenticate }, async (req) => {
    const { id } = paramsSchema.parse(req.params);
    const conversation = owned(id, req.auth!.user.id);
    const documents = new Map(
      store.listDocuments(id).map((document) => [document.messageId, toClientDocument(document)])
    );
    return {
      conversation,
      messages: store
        .listMessages(id)
        .map((message) => ({ ...message, document: documents.get(message.id) ?? null })),
    };
  });

  // Convierte una respuesta existente en .docx/.pptx sin volver a llamar al modelo.
  app.post(
    '/api/conversations/:id/messages/:messageId/document',
    { preHandler: authenticate },
    async (req) => {
      const { id, messageId } = z
        .object({ id: idSchema, messageId: idSchema })
        .parse(req.params);
      const conversation = owned(id, req.auth!.user.id);
      const message = store.getMessageById(id, messageId);
      if (!message || message.role !== 'assistant') throw notFound('Mensaje no encontrado');
      if (!message.content.trim()) throw badRequest('El mensaje no tiene contenido');

      const { kind } = messageDocumentSchema.parse(req.body ?? {});
      const existing = store.listDocumentsForMessage(messageId);
      const same = existing.find((document) => document.kind === kind);
      if (same) return { document: toClientDocument(same), created: false };

      const fallback = conversation.title || 'Documento';
      const title =
        kind === 'docx'
          ? docxTitle(message.content, fallback)
          : pptxTitle(message.content, conversation.title || 'Presentación');
      const model = message.model ?? conversation.model;
      const buffer =
        kind === 'docx'
          ? await buildDocx({ markdown: message.content, title, model })
          : await buildPptx({ markdown: message.content, title, model });

      // Si la respuesta ya tenía otro formato, se reemplaza.
      removeDocumentFiles(existing);
      for (const document of existing) store.deleteDocument(document.id);

      const document = saveDocument({
        userId: req.auth!.user.id,
        conversationId: id,
        messageId,
        kind,
        buffer,
        title,
      });

      return { document, created: true };
    }
  );

  app.patch('/api/conversations/:id', { preHandler: authenticate }, async (req) => {
    const { id } = paramsSchema.parse(req.params);
    const patch = updateSchema.parse(req.body ?? {});
    const previous = owned(id, req.auth!.user.id);

    if (patch.model && !isAllowedModel(patch.model)) throw badRequest('Modelo no permitido');

    const conversation = store.updateConversation(id, req.auth!.user.id, patch);

    // Al cambiar de modelo se libera el anterior para no acumular pesos en RAM,
    // salvo que otra generación lo esté usando en este momento.
    if (
      config.unloadOnSwitch &&
      patch.model &&
      patch.model !== previous.model
    ) {
      if (modelInUse(previous.model)) pendingUnloads.add(previous.model);
      else void unloadModel(previous.model);
    }

    return { conversation };
  });

  app.delete('/api/conversations/:id', { preHandler: authenticate }, async (req, reply) => {
    const { id } = paramsSchema.parse(req.params);
    owned(id, req.auth!.user.id);
    if (activeStreams.has(id)) throw new HttpError(409, 'Hay una respuesta en curso');
    const documents = store.listDocuments(id);
    if (!store.deleteConversation(id, req.auth!.user.id)) throw notFound('Conversación no encontrada');
    removeDocumentFiles(documents);
    reply.code(204);
  });

  /* ------------------------- enlaces públicos ------------------------- */

  // Crea (o reutiliza) el enlace público de solo lectura.
  app.post('/api/conversations/:id/share', { preHandler: authenticate }, async (req) => {
    const { id } = paramsSchema.parse(req.params);
    const conversation = owned(id, req.auth!.user.id);
    if (conversation.shareToken) {
      return { token: conversation.shareToken, conversation };
    }
    const token = randomBytes(24).toString('base64url');
    const updated = store.setConversationShareToken(id, req.auth!.user.id, token);
    if (!updated) throw notFound('Conversación no encontrada');
    return { token, conversation: updated };
  });

  // Revoca el enlace público: las visitas posteriores reciben 404.
  app.delete('/api/conversations/:id/share', { preHandler: authenticate }, async (req) => {
    const { id } = paramsSchema.parse(req.params);
    owned(id, req.auth!.user.id);
    const conversation = store.setConversationShareToken(id, req.auth!.user.id, null);
    if (!conversation) throw notFound('Conversación no encontrada');
    return { conversation };
  });

  // Lectura pública del enlace compartido. Sin autenticación: el token es la credencial.
  app.get('/api/shared/:token', async (req, reply) => {
    const { token } = z
      .object({ token: z.string().min(16).max(128) })
      .parse(req.params);
    const conversation = store.getConversationByShareToken(token);
    if (!conversation) throw notFound('Enlace no válido o revocado');

    reply.header('cache-control', 'no-store');
    reply.header('x-robots-tag', 'noindex, nofollow');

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
      })),
    };
  });

  app.get('/api/conversations/:id/export', { preHandler: authenticate }, async (req, reply) => {
    const { id } = paramsSchema.parse(req.params);
    const format = z.enum(['md', 'json']).parse((req.query as { format?: string }).format ?? 'md');
    const conversation = owned(id, req.auth!.user.id);
    const messages = store.listMessages(id);

    if (format === 'json') {
      reply.header('content-disposition', `attachment; filename="localia-${id.slice(0, 8)}.json"`);
      reply.type('application/json; charset=utf-8');
      return { conversation, messages };
    }

    const lines: string[] = [
      `# ${conversation.title || 'Conversación'}`,
      '',
      `- Modelo: \`${conversation.model}\``,
      `- Creada: ${new Date(conversation.createdAt).toLocaleString('es-ES')}`,
      `- Mensajes: ${messages.length}`,
      '',
      '---',
      '',
    ];

    for (const message of messages) {
      lines.push(message.role === 'user' ? '## Tú' : `## IA Local${message.model ? ` · ${message.model}` : ''}`);
      lines.push('');
      if (message.thinking.trim()) {
        lines.push('<details><summary>Razonamiento</summary>', '', '```text', message.thinking.trim(), '```', '', '</details>', '');
      }
      lines.push(message.content.trim() || '_(sin contenido)_', '');
    }

    reply.header('content-disposition', `attachment; filename="localia-${id.slice(0, 8)}.md"`);
    reply.type('text/markdown; charset=utf-8');
    return lines.join('\n');
  });

  app.post('/api/conversations/:id/messages', { preHandler: authenticate }, async (req: FastifyRequest, reply: FastifyReply) => {
    const { id } = paramsSchema.parse(req.params);
    const user = req.auth!.user;
    const conversation = owned(id, user.id);
    const body = messageSchema.parse(req.body ?? {});

    if (activeStreams.has(id)) throw new HttpError(409, 'Ya hay una respuesta en curso');
    if (!body.regenerate && !body.content?.trim()) {
      throw badRequest('El mensaje está vacío');
    }

    // Reserva la conversación antes de cualquier await: dos peticiones
    // simultáneas no pueden pasar ambas la comprobación anterior.
    activeStreams.add(id);

    try {
      const models = await listModels().catch(() => null);
      if (!models) throw new HttpError(503, 'Ollama no está disponible');
      const modelInfo = models.find((m) => m.name === conversation.model);
      if (!modelInfo) throw badRequest(`El modelo ${conversation.model} no está instalado`);

      let userMessage: store.Message | null = null;
      let title = conversation.title;

      // Si la petición pide un documento, la respuesta se convierte en .docx/.pptx.
      const explicitDocument = body.document !== undefined;
      const docKind: DocumentKind | null =
        body.document ??
        detectDocumentKind(
          body.regenerate
            ? ([...store.listMessages(id)].reverse().find((m) => m.role === 'user')?.content ?? '')
            : body.content ?? ''
        );

      if (body.regenerate) {
        const previous = store.getLastAssistant(id);
        const removed = previous ? store.listDocumentsForMessage(previous.id) : [];
        store.deleteLastAssistant(id);
        if (!store.hasUserMessages(id)) throw badRequest('No hay nada que regenerar');
        removeDocumentFiles(removed);
      } else {
        userMessage = store.addMessage({
          conversationId: id,
          role: 'user',
          content: body.content!.trim(),
        });
        if (!title) {
          title = deriveTitle(body.content!);
          store.updateConversation(id, user.id, { title });
        }
      }

      const payloadMessages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = store
        .listMessages(id)
        .filter((m) => m.content.trim().length > 0)
        .map((m) => ({ role: m.role, content: m.content }));

      const lastContent = payloadMessages[payloadMessages.length - 1]?.content ?? '';
      if (Math.ceil(lastContent.length / CHARS_PER_TOKEN) > Math.floor(conversation.numCtx * 0.9)) {
        throw badRequest('El mensaje es demasiado largo para la ventana de contexto del modelo');
      }

      const systemPrompt = [
        conversation.systemPrompt.trim(),
        docKind ? documentInstruction(docKind) : '',
      ]
        .filter(Boolean)
        .join('\n\n');

      const context = fitToContext(payloadMessages, conversation.numCtx);
      if (systemPrompt) {
        context.unshift({ role: 'system', content: systemPrompt });
      }

      sseHeaders(reply);
      const raw = reply.raw;
      const send = makeSender(raw);

      send('meta', { conversationId: id, userMessage, title, documentKind: docKind });

      const controller = new AbortController();
      const onClose = () => controller.abort();
      raw.on('close', onClose);

      const timeout = setTimeout(() => controller.abort(), config.streamTimeoutMs);

      modelStarted(conversation.model);

      let content = '';
      let thinking = '';
      let stats: Record<string, unknown> | null = null;
      let finished = false;
      let failure: string | null = null;

      try {
        const stream = chatStream(
          {
            model: conversation.model,
            messages: context,
            stream: true,
            ...(modelInfo.capabilities.includes('thinking') ? { think: true } : {}),
            options: { temperature: conversation.temperature, num_ctx: conversation.numCtx },
          },
          controller.signal
        );

        for await (const chunk of stream) {
          if (chunk.error) throw new Error(chunk.error);

          if (chunk.message?.thinking) {
            thinking += chunk.message.thinking;
            send('thinking', { text: chunk.message.thinking });
          }
          if (chunk.message?.content) {
            content += chunk.message.content;
            send('token', { text: chunk.message.content });
          }
          if (chunk.done) {
            stats = pickStats(chunk);
            finished = true;
            break;
          }
        }
      } catch (err) {
        if (!controller.signal.aborted) {
          failure = err instanceof Error ? err.message : 'Error desconocido al hablar con Ollama';
          send('error', { message: failure });
        }
      } finally {
        clearTimeout(timeout);
        raw.off('close', onClose);
        modelFinished(conversation.model);
      }

      let assistant: store.Message | null = null;
      if (content.trim() || thinking.trim()) {
        assistant = store.addMessage({
          conversationId: id,
          role: 'assistant',
          content: content.trim(),
          thinking: thinking.trim(),
          model: conversation.model,
          stats,
          stopped: !finished,
        });
      }

      let document: Awaited<ReturnType<typeof saveDocument>> | null = null;
      let documentError: string | null = null;

      if (assistant && docKind && finished && content.trim()) {
        // Una detección automática no debe convertir respuestas triviales en archivos.
        const worthDocument =
          explicitDocument || content.trim().length >= 120 || /^#{1,6}\s/m.test(content);
        if (worthDocument) {
          try {
            const fallbackTitle = title || conversation.title || 'Documento';
            const docTitle =
              docKind === 'docx'
                ? docxTitle(content.trim(), fallbackTitle)
                : pptxTitle(content.trim(), title || conversation.title || 'Presentación');

            const buffer =
              docKind === 'docx'
                ? await buildDocx({
                    markdown: content.trim(),
                    title: docTitle,
                    model: conversation.model,
                  })
                : await buildPptx({
                    markdown: content.trim(),
                    title: docTitle,
                    model: conversation.model,
                  });

            document = saveDocument({
              userId: user.id,
              conversationId: id,
              messageId: assistant.id,
              kind: docKind,
              buffer,
              title: docTitle,
            });
          } catch (err) {
            documentError =
              'No se pudo generar el documento. El texto de la respuesta sí se guardó.';
            req.log.error({ err }, 'document generation failed');
          }
        }
      }

      send('done', {
        message: assistant,
        stats,
        stopped: !finished,
        title,
        failed: failure,
        document,
        documentError,
      });

      if (!raw.writableEnded) raw.end();
      return reply;
    } finally {
      activeStreams.delete(id);
    }
  });
}
