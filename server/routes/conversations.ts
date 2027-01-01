import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { config } from '../config.ts';
import { authenticate } from '../security.ts';
import * as store from '../store.ts';
import { badRequest, notFound, HttpError } from '../errors.ts';
import { chatStream, isAllowedModel, listModels, thinkingOption } from '../ollama.ts';
import { detectDocumentKind, documentInstruction, type DocumentKind } from '../documents/kind.ts';
import { buildDocx, docxTitle } from '../documents/docx.ts';
import { buildPptx, pptxTitle } from '../documents/pptx.ts';
import { removeDocumentFiles, saveDocument, toClientDocument } from '../documents/store.ts';
import { toClientAttachment } from './attachments.ts';
import { sharedRoutes } from './shared.ts';
import {
  ATTACHMENT_INSTRUCTION,
  ATTACHMENT_MARK,
  CHARS_PER_TOKEN,
  MAX_AUTO_CONTEXT,
  RESPONSE_RESERVE_TOKENS,
  activeStreams,
  assertContextAllowed,
  attachmentBlock,
  createSchema,
  deriveTitle,
  effectiveModel,
  fitToContext,
  idSchema,
  isAdminReq,
  isImageAttachment,
  makeSender,
  messageTokens,
  messageDocumentSchema,
  messageSchema,
  modelFinished,
  owned,
  paramsSchema,
  pickStats,
  prepareModelForChat,
  promptBudget,
  releaseOtherModels,
  tryReserveStream,
  sseHeaders,
  startHeartbeat,
  updateSchema,
} from './conversation-helpers.ts';
export { fitToContext } from './conversation-helpers.ts';

export default async function conversationRoutes(app: FastifyInstance): Promise<void> {
  await sharedRoutes(app);

  app.get('/api/conversations', { preHandler: authenticate }, async (req) => {
    const query = z.object({ q: z.string().trim().max(120).optional() }).parse(req.query ?? {});
    return { conversations: store.listConversations(req.auth!.user.id, query.q ?? '') };
  });

  app.post('/api/conversations', { preHandler: authenticate }, async (req, reply) => {
    const body = createSchema.parse(req.body ?? {});
    assertContextAllowed(req, body.numCtx);
    const model = isAdminReq(req) ? body.model : effectiveModel(req, undefined);
    if (!isAllowedModel(model)) throw badRequest('Modelo no permitido');

    const conversation = store.createConversation({
      userId: req.auth!.user.id,
      model,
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
      store.listDocuments(id).map((document) => [document.messageId, toClientDocument(document)]),
    );
    const attachments = new Map<string, ReturnType<typeof toClientAttachment>[]>();
    for (const attachment of store.listAttachments(id)) {
      if (!attachment.messageId) continue;
      const list = attachments.get(attachment.messageId) ?? [];
      list.push(toClientAttachment(attachment));
      attachments.set(attachment.messageId, list);
    }
    return {
      conversation,
      messages: store.listMessages(id).map((message) => ({
        ...message,
        document: documents.get(message.id) ?? null,
        attachments: attachments.get(message.id) ?? [],
      })),
    };
  });

  // Convierte una respuesta existente en .docx/.pptx sin volver a llamar al modelo.
  app.post(
    '/api/conversations/:id/messages/:messageId/document',
    { preHandler: authenticate },
    async (req) => {
      const { id, messageId } = z.object({ id: idSchema, messageId: idSchema }).parse(req.params);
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
    },
  );

  // Edita un mensaje del usuario y descarta la respuesta y los turnos
  // posteriores. El cliente puede pedir después una regeneración.
  app.patch(
    '/api/conversations/:id/messages/:messageId',
    { preHandler: authenticate },
    async (req) => {
      const { id, messageId } = z.object({ id: idSchema, messageId: idSchema }).parse(req.params);
      if (activeStreams.has(id)) throw new HttpError(409, 'Hay una respuesta en curso');
      owned(id, req.auth!.user.id);
      const { content } = z
        .object({ content: z.string().trim().min(1).max(100_000) })
        .parse(req.body ?? {});
      const message = store.getMessageById(id, messageId);
      if (!message) throw notFound('Mensaje no encontrado');
      if (message.role !== 'user') {
        throw badRequest('Solo se pueden editar los mensajes del usuario');
      }
      const result = store.editUserMessage(id, messageId, content);
      if (!result) throw notFound('Mensaje no encontrado');
      removeDocumentFiles(result.removedDocuments);
      return {
        message: result.message,
        deletedMessageIds: result.deletedMessageIds,
      };
    },
  );

  app.patch('/api/conversations/:id', { preHandler: authenticate }, async (req) => {
    const { id } = paramsSchema.parse(req.params);
    const { model: requestedModel, ...rest } = updateSchema.parse(req.body ?? {});
    assertContextAllowed(req, rest.numCtx);
    const previous = owned(id, req.auth!.user.id);

    // Un usuario común no puede cambiar el modelo: se fuerza el fijado.
    const patch: typeof rest & { model?: string } = { ...rest };
    if (isAdminReq(req)) {
      if (requestedModel && !isAllowedModel(requestedModel))
        throw badRequest('Modelo no permitido');
      if (requestedModel) patch.model = requestedModel;
    } else {
      patch.model = effectiveModel(req, undefined);
    }

    const conversation = store.updateConversation(id, req.auth!.user.id, patch);

    // Al cambiar de modelo se libera el anterior para no acumular pesos en RAM.
    // Si otra generación lo está usando, se marca para descargarlo al terminar.
    let modelSwitch: { pending: string[] } | null = null;
    if (config.unloadOnSwitch && patch.model && patch.model !== previous.model) {
      const result = await releaseOtherModels(patch.model, { waitForInUse: false });
      modelSwitch = { pending: result.pending };
    }

    return { conversation, modelSwitch };
  });

  app.delete('/api/conversations/:id', { preHandler: authenticate }, async (req, reply) => {
    const { id } = paramsSchema.parse(req.params);
    owned(id, req.auth!.user.id);
    if (activeStreams.has(id)) throw new HttpError(409, 'Hay una respuesta en curso');
    const documents = store.listDocuments(id);
    if (!store.deleteConversation(id, req.auth!.user.id))
      throw notFound('Conversación no encontrada');
    removeDocumentFiles(documents);
    reply.code(204);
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
      lines.push(
        message.role === 'user'
          ? '## Tú'
          : `## IA Local${message.model ? ` · ${message.model}` : ''}`,
      );
      lines.push('');
      if (message.thinking.trim()) {
        lines.push(
          '<details><summary>Razonamiento</summary>',
          '',
          '```text',
          message.thinking.trim(),
          '```',
          '',
          '</details>',
          '',
        );
      }
      lines.push(message.content.trim() || '_(sin contenido)_', '');
    }

    reply.header('content-disposition', `attachment; filename="localia-${id.slice(0, 8)}.md"`);
    reply.type('text/markdown; charset=utf-8');
    return lines.join('\n');
  });

  app.post(
    '/api/conversations/:id/messages',
    { preHandler: authenticate },
    async (req: FastifyRequest, reply: FastifyReply) => {
      const { id } = paramsSchema.parse(req.params);
      const user = req.auth!.user;
      const conversation = owned(id, user.id);
      const body = messageSchema.parse(req.body ?? {});

      if (activeStreams.has(id)) throw new HttpError(409, 'Ya hay una respuesta en curso');
      if (!body.regenerate && !body.content?.trim()) {
        throw badRequest('El mensaje está vacío');
      }

      // Archivos subidos con la petición: deben seguir pendientes y ser del usuario.
      const pendingAttachments: store.AttachmentRecord[] = [];
      for (const attachmentId of body.regenerate ? [] : (body.attachmentIds ?? [])) {
        const row = store.getAttachmentForUser(attachmentId, user.id);
        if (!row || row.messageId) {
          throw badRequest('Algún archivo adjunto ya no está disponible. Vuelve a subirlo.');
        }
        pendingAttachments.push(row);
      }

      // Límite global de generaciones simultáneas: en hardware pequeño varias
      // generaciones paralelas saturan Ollama y la máquina. La reserva es
      // atómica y ocurre antes de cualquier await, así que dos peticiones
      // simultáneas no pueden superar el límite.
      if (!tryReserveStream(id)) {
        throw new HttpError(
          429,
          `El servidor está ocupado generando otras respuestas (${activeStreams.size}/${config.maxConcurrentGenerations}). Inténtalo de nuevo en unos segundos.`,
        );
      }

      try {
        const models = await listModels().catch(() => null);
        if (!models) throw new HttpError(503, 'Ollama no está disponible');
        // Un usuario común siempre responde con el modelo fijado, aunque su
        // conversación se creara antes del cambio.
        const activeModel = isAdminReq(req) ? conversation.model : effectiveModel(req, undefined);
        const modelInfo = models.find((m) => m.name === activeModel);
        if (!modelInfo) throw badRequest(`El modelo ${activeModel} no está instalado`);
        if (activeModel !== conversation.model) {
          store.updateConversation(id, user.id, { model: activeModel });
        }

        let userMessage: store.Message | null = null;
        let title = conversation.title;

        // Historial que se enviará al modelo. Las imágenes solo se reenvían en
        // el turno del usuario más reciente: las de turnos antiguos ya no aportan
        // y consumen mucha ventana.
        const stored = store.listMessages(id);
        if (body.regenerate && !store.hasUserMessages(id)) {
          throw badRequest('No hay nada que regenerar');
        }
        const previousAssistant = body.regenerate ? store.getLastAssistant(id) : null;
        const history = body.regenerate
          ? stored.filter((message) => message.id !== previousAssistant?.id)
          : stored;

        type Turn = {
          role: 'user' | 'assistant';
          content: string;
          files: store.AttachmentRecord[];
        };
        const turns: Turn[] = history.map((message) => ({
          role: message.role,
          content: message.content,
          files: store.listAttachmentsForMessage(message.id),
        }));
        if (!body.regenerate) {
          turns.push({ role: 'user', content: body.content!.trim(), files: pendingAttachments });
        }

        const promptText = body.regenerate
          ? ([...turns].reverse().find((turn) => turn.role === 'user')?.content ?? '')
          : body.content!.trim();
        // Si la petición pide un documento, la respuesta se convierte en .docx/.pptx.
        const explicitDocument = body.document !== undefined;
        const docKind: DocumentKind | null = body.document ?? detectDocumentKind(promptText);
        if (!body.regenerate && !title) title = deriveTitle(promptText);

        const lastUserIndex = turns.reduce(
          (last, turn, index) => (turn.role === 'user' ? index : last),
          -1,
        );
        const payloadMessages: Array<{
          role: 'system' | 'user' | 'assistant';
          content: string;
          images?: string[];
        }> = turns
          .map((turn, index) => {
            const images =
              index === lastUserIndex
                ? turn.files
                    .filter(isImageAttachment)
                    .map((file) => file.imageData!.toString('base64'))
                : [];
            return {
              role: turn.role,
              content: [
                turn.content,
                ...turn.files.map((file) => attachmentBlock(file, index === lastUserIndex)),
              ]
                .filter((part) => part.trim().length > 0)
                .join('\n\n'),
              ...(images.length ? { images } : {}),
            };
          })
          .filter(
            (message) => message.content.trim().length > 0 || (message.images?.length ?? 0) > 0,
          );

        if (payloadMessages.length === 0) throw badRequest('El mensaje está vacío');

        // Si hay imágenes, el modelo debe saber ver imágenes (capacidad vision, si viene informada).
        const hasImages = payloadMessages.some((message) => (message.images?.length ?? 0) > 0);
        if (hasImages) {
          const caps = modelInfo.capabilities ?? [];
          if (caps.length > 0 && !caps.includes('vision')) {
            throw badRequest(
              'El modelo seleccionado no puede ver imágenes. Cambia a un modelo con visión, como gemma4:e2b-it-qat.',
            );
          }
        }

        const systemPrompt = [
          conversation.systemPrompt.trim(),
          payloadMessages.some(
            (message) =>
              (message.images?.length ?? 0) > 0 || message.content.includes(ATTACHMENT_MARK),
          )
            ? ATTACHMENT_INSTRUCTION
            : '',
          docKind ? documentInstruction(docKind) : '',
        ]
          .filter(Boolean)
          .join('\n\n');

        let numCtx = conversation.numCtx;
        let grownContext: number | null = null;
        const modelLimit =
          modelInfo.context && modelInfo.context > 0 ? modelInfo.context : MAX_AUTO_CONTEXT;
        const contextCeiling = Math.min(
          MAX_AUTO_CONTEXT,
          modelLimit,
          isAdminReq(req) ? MAX_AUTO_CONTEXT : config.maxUserContext,
        );

        // Una conversación antigua pudo guardar un contexto mayor del permitido
        // al rol actual: se recorta antes de calcular el presupuesto.
        if (numCtx > contextCeiling) {
          const updated = store.updateConversation(id, user.id, { numCtx: contextCeiling });
          numCtx = updated?.numCtx ?? contextCeiling;
        }

        const lastPayload = payloadMessages[payloadMessages.length - 1];
        const systemTokens = systemPrompt
          ? Math.ceil(systemPrompt.length / CHARS_PER_TOKEN) + 8
          : 0;
        const needed = messageTokens(lastPayload) + systemTokens;
        if (needed > promptBudget(numCtx)) {
          // Un archivo adjunto puede no caber en la ventana actual: se amplía
          // hasta el límite del modelo (o el del rol) en vez de rechazar.
          // Margen para la respuesta, redondeado a 4096: una ventana mayor de la
          // necesaria gasta memoria y hace más lento el proceso del prompt. Hay
          // que descontar el 10 % que promptBudget deja libre; si no, el
          // redondeo se queda corto justo al cruzar un múltiplo.
          const wanted = Math.max(
            8192,
            Math.ceil((needed + RESPONSE_RESERVE_TOKENS) / 0.9 / 4096) * 4096,
          );
          const target = Math.min(wanted, modelLimit, contextCeiling);

          if (needed > promptBudget(target)) {
            throw badRequest(
              'El contenido (mensaje, adjunto o instrucciones del sistema) es demasiado grande para el modelo seleccionado. Acórtalo o usa un modelo con más contexto.',
            );
          }

          const grew = target > numCtx;
          const updated = store.updateConversation(id, user.id, { numCtx: target });
          if (updated) {
            numCtx = updated.numCtx;
            if (grew) grownContext = numCtx;
          }
        }

        const context = fitToContext(payloadMessages, numCtx, { systemPrompt });
        if (systemPrompt) {
          context.unshift({ role: 'system', content: systemPrompt });
        }

        // Todo el payload ya está validado: solo ahora se toca el historial.
        if (body.regenerate) {
          const removed = previousAssistant
            ? store.listDocumentsForMessage(previousAssistant.id)
            : [];
          store.deleteLastAssistant(id);
          removeDocumentFiles(removed);
        } else {
          userMessage = store.addMessage({
            conversationId: id,
            role: 'user',
            content: body.content!.trim(),
          });
          if (pendingAttachments.length) {
            store.attachToMessage({
              ids: pendingAttachments.map((attachment) => attachment.id),
              userId: user.id,
              conversationId: id,
              messageId: userMessage.id,
            });
          }
          if (title !== conversation.title) {
            store.updateConversation(id, user.id, { title });
          }
        }

        sseHeaders(reply);
        const raw = reply.raw;
        const send = makeSender(raw);

        send('meta', {
          conversationId: id,
          userMessage,
          title,
          documentKind: docKind,
          attachments: store
            .listAttachmentsForMessage(userMessage?.id ?? '')
            .map(toClientAttachment),
          numCtx: grownContext,
        });

        const controller = new AbortController();
        const onClose = () => controller.abort();
        const onError = () => controller.abort();
        raw.on('close', onClose);
        // Sin listener, un error al escribir tras cerrar el cliente tumbaría el proceso.
        raw.on('error', onError);

        // Mantiene la conexión viva mientras el modelo piensa (puede haber varios
        // segundos sin ningún evento).
        const heartbeat = startHeartbeat(raw);

        let content = '';
        let thinking = '';
        let stats: Record<string, unknown> | null = null;
        let finished = false;
        let failure: string | null = null;
        let failureStalled = false;
        let timedOut = false;
        let modelActive = false;

        // Corte global de la generación. Sin `timedOut`, el aborto se confundía
        // con un cierre del cliente y el usuario no recibía ningún aviso.
        const timeout = setTimeout(() => {
          timedOut = true;
          controller.abort();
        }, config.streamTimeoutMs);

        // Si Ollama no manda nada en este tiempo, la petición queda colgada.
        // Se corta con un mensaje claro en vez de dejar la interfaz en «pensando».
        const firstTokenMs = 240_000;
        let idle: NodeJS.Timeout | null = null;

        try {
          // Antes de cargar el modelo nuevo se espera a que terminen las
          // generaciones de otros modelos y se liberan de memoria.
          await prepareModelForChat(activeModel, {
            signal: controller.signal,
            onPhase: (phase) => send('model-status', phase),
          });
          modelActive = true;
          if (controller.signal.aborted) throw new Error('Cambio de modelo cancelado');

          idle = setTimeout(() => {
            failureStalled = true;
            controller.abort();
          }, firstTokenMs);

          const think = thinkingOption(modelInfo);
          const stream = chatStream(
            {
              model: activeModel,
              messages: context,
              stream: true,
              ...(think !== undefined ? { think } : {}),
              options: { temperature: conversation.temperature, num_ctx: numCtx },
            },
            controller.signal,
          );

          let firstChunk = true;
          for await (const chunk of stream) {
            if (chunk.error) throw new Error(chunk.error);

            if (firstChunk) {
              firstChunk = false;
              send('model-status', { phase: 'ready', model: activeModel });
            }

            // Un trozo nuevo reinicia la espera: la generación avanza.
            if (idle) clearTimeout(idle);
            idle = setTimeout(() => {
              failureStalled = true;
              controller.abort();
            }, 120_000);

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
          if (failureStalled) {
            failure = 'El modelo no respondió a tiempo. Vuelve a intentarlo.';
            send('error', { message: failure });
          } else if (timedOut) {
            failure = 'La generación superó el tiempo máximo permitido. Vuelve a intentarlo.';
            send('error', { message: failure });
          } else if (!controller.signal.aborted) {
            failure = err instanceof Error ? err.message : 'Error desconocido al hablar con Ollama';
            send('error', { message: failure });
          }
        } finally {
          clearInterval(heartbeat);
          if (idle) clearTimeout(idle);
          clearTimeout(timeout);
          raw.off('close', onClose);
          // El listener de error se queda: si el socket falla al vaciar los
          // últimos bytes, sin él el proceso moriría por un 'error' no capturado.
          if (modelActive) modelFinished(activeModel);
        }

        let assistant: store.Message | null = null;
        if (content.trim() || thinking.trim()) {
          assistant = store.addMessage({
            conversationId: id,
            role: 'assistant',
            content: content.trim(),
            thinking: thinking.trim(),
            model: activeModel,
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
                      model: activeModel,
                    })
                  : await buildPptx({
                      markdown: content.trim(),
                      title: docTitle,
                      model: activeModel,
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
    },
  );
}
