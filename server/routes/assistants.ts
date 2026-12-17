import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { config } from '../config.ts';
import { authenticate } from '../security.ts';
import * as store from '../store.ts';
import { badRequest, forbidden, notFound } from '../errors.ts';
import { isAllowedModel } from '../ollama.ts';

const idSchema = z.string().min(8).max(64);
const paramsSchema = z.object({ id: idSchema });

const fieldsSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'El nombre es obligatorio')
    .max(80, 'El nombre no puede superar 80 caracteres'),
  description: z
    .string()
    .trim()
    .max(500, 'La descripción no puede superar 500 caracteres')
    .optional(),
  icon: z
    .string()
    .trim()
    .max(30)
    .regex(/^[a-z0-9-]*$/, 'Icono no válido')
    .optional(),
  systemPrompt: z
    .string()
    .max(8000, 'Las instrucciones no pueden superar 8000 caracteres')
    .optional(),
  model: z.string().trim().min(1).max(200),
  temperature: z.number().min(0).max(2).optional(),
  numCtx: z.number().int().min(512).max(131072).optional(),
  documentMode: z.enum(['docx', 'pptx']).nullable().optional(),
  visibility: z.enum(['private', 'global']).optional(),
});

const createSchema = fieldsSchema;
const updateSchema = fieldsSchema.partial();

const MAX_CONTEXT = 131072;

function isAdminReq(req: FastifyRequest): boolean {
  return req.auth?.user?.role === 'admin';
}

/** Modelo permitido para el rol: el común siempre usa el modelo por defecto. */
function resolveModel(req: FastifyRequest, requested: string): string {
  if (isAdminReq(req)) return requested;
  return store.getDefaultModel() || config.defaultModelEnv || config.defaultUserModel;
}

/** Un usuario común no puede configurar más contexto del permitido a su rol. */
function resolveNumCtx(
  req: FastifyRequest,
  requested: number | undefined,
  current?: number,
): number {
  const max = isAdminReq(req) ? MAX_CONTEXT : config.maxUserContext;
  const value = requested ?? current ?? 8192;
  if (requested !== undefined && !isAdminReq(req) && requested > max) {
    throw badRequest(`La ventana de contexto máxima para tu cuenta es ${max} tokens.`);
  }
  return Math.min(value, max);
}

function assertVisibility(
  req: FastifyRequest,
  visibility: string | undefined,
): store.AssistantVisibility {
  const value: store.AssistantVisibility = visibility === 'global' ? 'global' : 'private';
  if (value === 'global' && !isAdminReq(req)) {
    throw forbidden('Solo un administrador puede publicar asistentes globales');
  }
  return value;
}

/**Un asistente global solo lo gestiona un administrador; uno privado, su dueño. */
function manageable(req: FastifyRequest, assistant: store.Assistant): void {
  const user = req.auth!.user;
  if (assistant.visibility === 'global') {
    if (user.role !== 'admin') {
      throw forbidden('Solo un administrador puede modificar asistentes globales');
    }
    return;
  }
  if (assistant.ownerId !== user.id) throw notFound('Asistente no encontrado');
}

function auditAssistant(
  req: FastifyRequest,
  event: store.AuditEvent,
  assistant: { id: string; name: string },
  detail?: string,
): void {
  store.audit({
    event,
    actorUserId: req.auth!.user.id,
    actorUsername: req.auth!.user.username,
    ip: req.ip,
    userAgent: req.headers['user-agent'] ?? null,
    detail: detail ?? `${assistant.name} (${assistant.id})`,
  });
}

function assertAssistantsEnabled(req: FastifyRequest): void {
  if (!req.auth!.user.assistantsEnabled) {
    throw forbidden('Los asistentes no están activados para tu cuenta');
  }
}

export default async function assistantRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/assistants', { preHandler: authenticate }, async (req) => {
    const user = req.auth!.user;
    return {
      assistants: user.assistantsEnabled ? store.listAssistants(user.id) : [],
      layout: store.getAssistantLayout(),
      enabled: user.assistantsEnabled,
    };
  });

  app.post('/api/assistants', { preHandler: authenticate }, async (req, reply) => {
    assertAssistantsEnabled(req);
    const body = createSchema.parse(req.body ?? {});
    const user = req.auth!.user;
    const visibility = assertVisibility(req, body.visibility ?? 'private');
    const model = resolveModel(req, body.model);
    if (!isAllowedModel(model)) throw badRequest('Modelo no permitido');
    const numCtx = resolveNumCtx(req, body.numCtx);

    const assistant = store.createAssistant({
      ownerId: visibility === 'global' ? null : user.id,
      name: body.name,
      description: body.description ?? '',
      icon: body.icon || 'bot',
      systemPrompt: body.systemPrompt ?? '',
      model,
      temperature: body.temperature ?? 0.8,
      numCtx,
      documentMode: body.documentMode ?? null,
      visibility,
    });
    auditAssistant(
      req,
      'assistant_created',
      assistant,
      `${assistant.name} (${assistant.id}) ${visibility}`,
    );
    reply.code(201);
    return { assistant };
  });

  app.patch('/api/assistants/:id', { preHandler: authenticate }, async (req) => {
    assertAssistantsEnabled(req);
    const { id } = paramsSchema.parse(req.params);
    const body = updateSchema.parse(req.body ?? {});
    const assistant = store.getAssistant(id);
    if (!assistant) throw notFound('Asistente no encontrado');
    manageable(req, assistant);

    const patch: Parameters<typeof store.updateAssistant>[1] = {};
    if (body.name !== undefined) patch.name = body.name;
    if (body.description !== undefined) patch.description = body.description;
    if (body.icon !== undefined) patch.icon = body.icon || 'bot';
    if (body.systemPrompt !== undefined) patch.systemPrompt = body.systemPrompt;
    if (body.temperature !== undefined) patch.temperature = body.temperature;
    if (body.documentMode !== undefined) patch.documentMode = body.documentMode;
    if (body.model !== undefined) {
      const model = resolveModel(req, body.model);
      if (!isAllowedModel(model)) throw badRequest('Modelo no permitido');
      patch.model = model;
    }
    if (body.numCtx !== undefined) {
      patch.numCtx = resolveNumCtx(req, body.numCtx, assistant.numCtx);
    }
    if (body.visibility !== undefined) {
      patch.visibility = assertVisibility(req, body.visibility);
      // Un asistente global no tiene dueño. Si un admin lo vuelve privado,
      // se lo queda él para que no quede invisible para todo el mundo.
      if (patch.visibility === 'global') patch.ownerId = null;
      else if (assistant.ownerId === null) patch.ownerId = req.auth!.user.id;
    }

    const updated = store.updateAssistant(id, patch);
    if (!updated) throw notFound('Asistente no encontrado');
    auditAssistant(req, 'assistant_updated', updated, `${updated.name} (${updated.id})`);
    return { assistant: updated };
  });

  app.delete('/api/assistants/:id', { preHandler: authenticate }, async (req, reply) => {
    assertAssistantsEnabled(req);
    const { id } = paramsSchema.parse(req.params);
    const assistant = store.getAssistant(id);
    if (!assistant) throw notFound('Asistente no encontrado');
    manageable(req, assistant);
    store.deleteAssistant(id);
    auditAssistant(req, 'assistant_deleted', assistant, `${assistant.name} (${assistant.id})`);
    reply.code(204);
  });

  // Crea una conversación nueva aplicando la configuración del asistente.
  // Nunca da acceso a conversaciones ni archivos de otros usuarios.
  app.post(
    '/api/assistants/:id/conversations',
    { preHandler: authenticate },
    async (req, reply) => {
      assertAssistantsEnabled(req);
      const { id } = paramsSchema.parse(req.params);
      const user = req.auth!.user;
      const assistant = store.getVisibleAssistant(id, user.id);
      if (!assistant) throw notFound('Asistente no encontrado');

      const model = resolveModel(req, assistant.model);
      if (!isAllowedModel(model)) {
        throw badRequest(
          isAdminReq(req)
            ? 'El modelo del asistente ya no está permitido. Edítalo antes de usarlo.'
            : 'Modelo no permitido',
        );
      }
      // El contexto del asistente se recorta al límite del rol si hace falta.
      const numCtx = Math.min(
        assistant.numCtx,
        isAdminReq(req) ? MAX_CONTEXT : config.maxUserContext,
      );

      const conversation = store.createConversation({
        userId: user.id,
        model,
        systemPrompt: assistant.systemPrompt,
        temperature: assistant.temperature,
        numCtx,
        assistantId: assistant.id,
      });
      auditAssistant(req, 'assistant_used', assistant, `conversación ${conversation.id}`);
      reply.code(201);
      return { conversation };
    },
  );
}
