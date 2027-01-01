import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { config } from '../config.ts';
import { tokenHash } from '../auth.ts';
import * as store from '../store.ts';
import type { ApiTokenScope } from '../repo/types.ts';
import { chatStream, isAllowedModel, listModels, thinkingOption } from '../ollama.ts';
import { checkUserRateLimit } from '../limits.ts';
import {
  activeStreams,
  deriveTitle,
  tryReserveStream,
  isAdminReq,
  modelFinished,
  pickStats,
  prepareModelForChat,
  promptBudget,
  ATTACHMENT_MARK,
  ATTACHMENT_INSTRUCTION,
} from './conversation-helpers.ts';
import { fitToContext } from './conversation-helpers.ts';

function openaiError(reply: FastifyReply, status: number, message: string, code?: string) {
  return reply.code(status).send({
    error: {
      message,
      type: status === 401 ? 'authentication_error' : 'invalid_request_error',
      code: code ?? null,
    },
  });
}

function bearerToken(req: FastifyRequest): string | null {
  const header = req.headers.authorization;
  if (!header || !/^Bearer\s+/i.test(header)) return null;
  return header.replace(/^Bearer\s+/i, '').trim() || null;
}

function contentToText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (part && typeof part === 'object' && 'text' in part) {
          return String((part as { text?: unknown }).text ?? '');
        }
        return '';
      })
      .join('');
  }
  return '';
}

const chatSchema = z.object({
  model: z.string().trim().min(1).max(200),
  messages: z
    .array(
      z.object({
        role: z.enum(['system', 'developer', 'user', 'assistant']),
        content: z.unknown(),
      }),
    )
    .min(1)
    .max(200),
  stream: z.boolean().optional(),
  temperature: z.number().min(0).max(2).optional(),
  top_p: z.number().min(0).max(1).optional(),
  max_tokens: z.number().int().min(1).max(131072).optional(),
  stream_options: z.object({ include_usage: z.boolean().optional() }).optional(),
});

export default async function openaiRoutes(app: FastifyInstance): Promise<void> {
  // Autenticación por Bearer token personal; no usa cookies ni CSRF porque no
  // está bajo /api/ y está pensada para integraciones servidor a servidor.
  const requireApiToken = (requiredScope: ApiTokenScope) => {
    return async (req: FastifyRequest, reply: FastifyReply) => {
      const token = bearerToken(req);
      if (!token) {
        await openaiError(
          reply,
          401,
          'Falta la cabecera Authorization: Bearer <token>',
          'missing_api_key',
        );
        return;
      }
      const found = store.findApiTokenUser(tokenHash(token));
      if (!found.ok) {
        if (found.reason === 'expired') {
          await openaiError(reply, 401, 'El token de API ha expirado', 'api_key_expired');
        } else {
          await openaiError(reply, 401, 'Token de API inválido', 'invalid_api_key');
        }
        return;
      }
      if (found.user.role === 'admin' && !found.user.mfaEnabled && store.getAdminMfaRequired()) {
        await openaiError(
          reply,
          403,
          'Los administradores deben tener MFA activado para usar la API',
          'mfa_required',
        );
        return;
      }
      if (!found.scopes.includes(requiredScope)) {
        await openaiError(
          reply,
          403,
          `El token de API no tiene el alcance necesario (${requiredScope})`,
          'insufficient_scope',
        );
        return;
      }
      store.touchApiToken(found.tokenId, req.ip ?? null);
      req.auth = {
        user: found.user,
        sessionId: `api:${found.tokenId}`,
        renewedUntil: null,
      };
    };
  };

  app.get('/v1/models', { preHandler: requireApiToken('models') }, async (_req, reply) => {
    try {
      const models = await listModels();
      return {
        object: 'list',
        data: models.map((model) => ({
          id: model.name,
          object: 'model',
          created: Math.floor(new Date(model.modifiedAt).getTime() / 1000) || 0,
          owned_by: 'localia',
        })),
      };
    } catch {
      return openaiError(reply, 502, 'Ollama no está disponible', 'ollama_unavailable');
    }
  });

  app.post('/v1/chat/completions', { preHandler: requireApiToken('chat') }, async (req, reply) => {
    const parsed = chatSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return openaiError(reply, 400, parsed.error.issues[0]?.message ?? 'Petición inválida');
    }
    const body = parsed.data;
    const user = req.auth!.user;

    const limit = checkUserRateLimit(`openai:${user.id}`, 60, 60_000);
    if (!limit.ok) {
      reply.header('retry-after', String(limit.retryAfterSeconds));
      return openaiError(
        reply,
        429,
        'Demasiadas peticiones. Espera un momento.',
        'rate_limit_exceeded',
      );
    }

    if (!isAllowedModel(body.model)) {
      return openaiError(reply, 400, 'Modelo no permitido');
    }
    if (!isAdminReq(req)) {
      const fixed = store.getDefaultModel() || config.defaultModelEnv || config.defaultUserModel;
      if (body.model !== fixed) {
        return openaiError(reply, 403, `Tu cuenta solo puede usar el modelo ${fixed}`);
      }
    }

    // Comprueba que Ollama responde y que el modelo está instalado antes de
    // crear la conversación o abrir el stream SSE (un 400/503 claro en vez de
    // un 200 con un evento de error).
    const models = await listModels().catch(() => null);
    if (!models) {
      return openaiError(reply, 503, 'Ollama no está disponible', 'ollama_unavailable');
    }
    const modelInfo = models.find((model) => model.name === body.model);
    if (!modelInfo) {
      return openaiError(reply, 400, `El modelo ${body.model} no está instalado`);
    }

    // Los mensajes de sistema se separan como prompt de sistema de la conversación.
    const systemPrompt = body.messages
      .filter((message) => message.role === 'system' || message.role === 'developer')
      .map((message) => contentToText(message.content))
      .filter(Boolean)
      .join('\n\n')
      .slice(0, 8000);

    const turns = body.messages
      .filter((message) => message.role === 'user' || message.role === 'assistant')
      .map((message) => ({
        role: message.role as 'user' | 'assistant',
        content: contentToText(message.content),
      }))
      .filter((message) => message.content.trim().length > 0);
    const lastUser = [...turns].reverse().find((turn) => turn.role === 'user');
    if (!lastUser) return openaiError(reply, 400, 'Falta un mensaje del usuario');

    const numCtx = Math.min(8192, isAdminReq(req) ? 8192 : config.maxUserContext);
    const systemTokens = systemPrompt ? Math.ceil(systemPrompt.length / 3) + 8 : 0;
    const lastTokens = Math.ceil(lastUser.content.length / 3) + 8;
    if (systemTokens + lastTokens > promptBudget(numCtx)) {
      return openaiError(reply, 400, 'El mensaje es demasiado grande para la ventana de contexto');
    }
    const context: Array<{ role: string; content: string }> = fitToContext(turns, numCtx, {
      systemPrompt,
    });
    const hasAttachmentMark = turns.some((turn) => turn.content.includes(ATTACHMENT_MARK));
    const fullSystem = [systemPrompt, hasAttachmentMark ? ATTACHMENT_INSTRUCTION : '']
      .filter(Boolean)
      .join('\n\n');
    if (fullSystem) context.unshift({ role: 'system', content: fullSystem });

    // Mismo límite global que el chat web. La reserva se hace de forma atómica
    // antes de crear la conversación, para no dejar conversaciones huérfanas ni
    // permitir que dos peticiones simultáneas superen el límite.
    const reservationKey = `openai:${randomBytes(8).toString('hex')}`;
    if (!tryReserveStream(reservationKey)) {
      return openaiError(
        reply,
        429,
        'El servidor está ocupado generando otras respuestas. Inténtalo de nuevo en unos segundos.',
        'rate_limit_exceeded',
      );
    }
    let conversation!: ReturnType<typeof store.createConversation>;
    try {
      conversation = store.createConversation({
        userId: user.id,
        model: body.model,
        systemPrompt,
        temperature: body.temperature ?? 0.8,
        numCtx,
      });
      store.updateConversation(conversation.id, user.id, { title: deriveTitle(lastUser.content) });
      store.addMessage({ conversationId: conversation.id, role: 'user', content: lastUser.content });
    } catch (err) {
      activeStreams.delete(reservationKey);
      throw err;
    }
    // La conversación ya existe: se indexa la reserva por su id para que el
    // bloqueo por conversación del chat web también la vea.
    activeStreams.delete(reservationKey);
    activeStreams.add(conversation.id);

    const created = Math.floor(Date.now() / 1000);
    const completionId = `chatcmpl-${randomBytes(12).toString('hex')}`;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), config.streamTimeoutMs);
    const onClose = () => controller.abort();

    // Los modelos de razonamiento (p. ej. Minico M2) necesitan el mismo
    // control de esfuerzo que en el chat web para no quedarse pensando.
    const think = thinkingOption(modelInfo);

    let modelActive = false;
    let finished = false;
    let content = '';
    let stats: Record<string, unknown> | null = null;

    reply.raw.on('close', onClose);
    reply.raw.on('error', onClose);

    let writeChunk: ((delta: Record<string, unknown>, finishReason: string | null) => void) | null =
      null;

    if (body.stream) {
      // La respuesta SSE se abre antes de preparar el modelo para poder
      // informar de cualquier error de liberación/carga con un evento claro.
      reply.hijack();
      reply.raw.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      });
      writeChunk = (delta: Record<string, unknown>, finishReason: string | null) => {
        if (reply.raw.writableEnded || reply.raw.destroyed) return;
        reply.raw.write(
          `data: ${JSON.stringify({
            id: completionId,
            object: 'chat.completion.chunk',
            created,
            model: body.model,
            choices: [{ index: 0, delta, finish_reason: finishReason }],
          })}\n\n`,
        );
      };
      writeChunk({ role: 'assistant', content: '' }, null);
    }

    try {
      // Antes de cargar el modelo pedido se libera cualquier otro que esté
      // ocupando memoria (esperando si tiene una generación en curso).
      await prepareModelForChat(body.model, { signal: controller.signal });
      modelActive = true;
      if (controller.signal.aborted) throw new Error('Cambio de modelo cancelado');

      const stream = chatStream(
        {
          model: body.model,
          messages: context,
          stream: true,
          ...(think !== undefined ? { think } : {}),
          options: {
            temperature: body.temperature ?? 0.8,
            ...(body.top_p !== undefined ? { top_p: body.top_p } : {}),
            ...(body.max_tokens !== undefined ? { num_predict: body.max_tokens } : {}),
            num_ctx: numCtx,
          },
        },
        controller.signal,
      );

      if (body.stream && writeChunk) {
        for await (const chunk of stream) {
          if (chunk.error) throw new Error(chunk.error);
          if (chunk.message?.content) {
            content += chunk.message.content;
            writeChunk({ content: chunk.message.content }, null);
          }
          if (chunk.done) {
            stats = pickStats(chunk);
            finished = true;
            break;
          }
        }
        writeChunk({}, finished ? 'stop' : 'length');
        if (body.stream_options?.include_usage) {
          const promptTokens = Number(stats?.promptEvalCount ?? 0) || 0;
          const completionTokens = Number(stats?.evalCount ?? 0) || 0;
          reply.raw.write(
            `data: ${JSON.stringify({
              id: completionId,
              object: 'chat.completion.chunk',
              created,
              model: body.model,
              choices: [],
              usage: {
                prompt_tokens: promptTokens,
                completion_tokens: completionTokens,
                total_tokens: promptTokens + completionTokens,
              },
            })}\n\n`,
          );
        }
        reply.raw.write('data: [DONE]\n\n');
        if (!reply.raw.writableEnded) reply.raw.end();
        store.addMessage({
          conversationId: conversation.id,
          role: 'assistant',
          content,
          model: body.model,
          stats,
          stopped: !finished,
        });
        return reply;
      }

      for await (const chunk of stream) {
        if (chunk.error) throw new Error(chunk.error);
        if (chunk.message?.content) content += chunk.message.content;
        if (chunk.done) {
          stats = pickStats(chunk);
          finished = true;
          break;
        }
      }
      store.addMessage({
        conversationId: conversation.id,
        role: 'assistant',
        content,
        model: body.model,
        stats,
        stopped: !finished,
      });
      const promptTokens = Number(stats?.promptEvalCount ?? 0) || 0;
      const completionTokens = Number(stats?.evalCount ?? 0) || 0;
      return {
        id: completionId,
        object: 'chat.completion',
        created,
        model: body.model,
        choices: [
          {
            index: 0,
            message: { role: 'assistant', content },
            finish_reason: finished ? 'stop' : 'length',
          },
        ],
        usage: {
          prompt_tokens: promptTokens,
          completion_tokens: completionTokens,
          total_tokens: promptTokens + completionTokens,
        },
      };
    } catch (err) {
      // Conserva la respuesta parcial si ya se recibió texto; si el fallo fue
      // antes de generar nada, elimina la conversación recién creada para no
      // dejar huérfanas que solo contienen el mensaje del usuario.
      if (content.trim()) {
        store.addMessage({
          conversationId: conversation.id,
          role: 'assistant',
          content: content.trim(),
          model: body.model,
          stats,
          stopped: true,
        });
      } else {
        store.deleteConversation(conversation.id, user.id);
      }
      if (body.stream) {
        if (!reply.raw.writableEnded) {
          reply.raw.write(
            `data: ${JSON.stringify({
              error: {
                message: err instanceof Error ? err.message : 'Error al hablar con Ollama',
                type: 'server_error',
              },
            })}\n\n`,
          );
          reply.raw.write('data: [DONE]\n\n');
          reply.raw.end();
        }
        return reply;
      }
      return openaiError(
        reply,
        502,
        err instanceof Error ? err.message : 'Error al hablar con Ollama',
      );
    } finally {
      activeStreams.delete(conversation.id);
      clearTimeout(timeout);
      reply.raw.off('close', onClose);
      reply.raw.off('error', onClose);
      if (modelActive) modelFinished(body.model);
    }
  });
}
