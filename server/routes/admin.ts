import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { config } from '../config.ts';
import { hashPasswordAsync } from '../auth.ts';
import { requireAdmin } from '../security.ts';
import * as store from '../store.ts';
import { badRequest, conflict, notFound } from '../errors.ts';
import { removeDocumentFiles } from '../documents/store.ts';
import { isAllowedModel } from '../ollama.ts';
import { releaseOtherModels } from './conversation-helpers.ts';

const usernameSchema = z
  .string()
  .trim()
  .min(3, 'El usuario debe tener al menos 3 caracteres')
  .max(32, 'El usuario no puede superar 32 caracteres')
  .regex(/^[a-zA-Z0-9._-]+$/, 'Solo se permiten letras, números, punto, guion y guion bajo');

const passwordSchema = z.string().min(8, 'La contraseña debe tener al menos 8 caracteres').max(200);

const idSchema = z.object({ id: z.string().min(8).max(64) });

function auditAdmin(
  req: any,
  event: store.AuditEvent,
  target: { id?: string | null; username?: string | null } | null,
  detail?: string,
): void {
  store.audit({
    event,
    actorUserId: req.auth!.user.id,
    actorUsername: req.auth!.user.username,
    targetUserId: target?.id ?? null,
    targetUsername: target?.username ?? null,
    ip: req.ip,
    userAgent: req.headers['user-agent'] ?? null,
    detail: detail ?? null,
  });
}

export default async function adminRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/admin/settings/default-model', { preHandler: requireAdmin }, async () => {
    const current = store.getDefaultModel() || config.defaultModelEnv || config.defaultUserModel;
    return { model: current };
  });

  app.patch('/api/admin/settings/default-model', { preHandler: requireAdmin }, async (req) => {
    const { model } = z.object({ model: z.string().trim().min(1).max(200) }).parse(req.body ?? {});
    if (!isAllowedModel(model)) throw badRequest('Modelo no permitido');
    const previous = store.getDefaultModel() || config.defaultModelEnv || config.defaultUserModel;
    let modelSwitch: { pending: string[] } | null = null;
    if (previous !== model) {
      store.setDefaultModel(model);
      auditAdmin(req, 'default_model_changed', null, `${previous} → ${model}`);
      if (config.unloadOnSwitch) {
        const result = await releaseOtherModels(model, { waitForInUse: false });
        modelSwitch = { pending: result.pending };
      }
    }
    return { model, modelSwitch };
  });

  // Estilo de presentación de los asistentes para todos los usuarios.
  app.get('/api/admin/settings/assistant-layout', { preHandler: requireAdmin }, async () => {
    return { layout: store.getAssistantLayout() };
  });

  app.patch('/api/admin/settings/assistant-layout', { preHandler: requireAdmin }, async (req) => {
    const { layout } = z.object({ layout: z.enum(store.ASSISTANT_LAYOUTS) }).parse(req.body ?? {});
    const previous = store.getAssistantLayout();
    if (previous !== layout) {
      store.setAssistantLayout(layout);
      auditAdmin(req, 'assistant_layout_changed', null, `${previous} → ${layout}`);
    }
    return { layout };
  });

  // Doble factor (TOTP) obligatorio para administradores. Desactivado por
  // defecto; el administrador lo activa o desactiva desde Usuarios.
  app.get('/api/admin/settings/admin-mfa', { preHandler: requireAdmin }, async () => {
    return { required: store.getAdminMfaRequired() };
  });

  app.patch('/api/admin/settings/admin-mfa', { preHandler: requireAdmin }, async (req) => {
    const { required } = z.object({ required: z.boolean() }).parse(req.body ?? {});
    const previous = store.getAdminMfaRequired();
    if (previous !== required) {
      store.setAdminMfaRequired(required);
      auditAdmin(req, 'admin_mfa_changed', null, required ? 'activado' : 'desactivado');
    }
    return {
      required,
      // Al activarlo, quien no tenga TOTP deberá volver a iniciar sesión para
      // enrolar su aplicación antes de seguir usando el panel de administración.
      enrollmentRequired: required && !req.auth!.user.mfaEnabled,
    };
  });

  app.get('/api/admin/users', { preHandler: requireAdmin }, async () => {
    return { users: store.listUsers() };
  });

  app.post('/api/admin/users', { preHandler: requireAdmin }, async (req, reply) => {
    const body = z
      .object({
        username: usernameSchema,
        password: passwordSchema,
        displayName: z.string().trim().max(60).optional(),
        role: z.enum(['admin', 'user']).optional(),
      })
      .parse(req.body ?? {});

    try {
      const user = store.createUser({
        username: body.username,
        displayName: body.displayName || body.username,
        passwordHash: await hashPasswordAsync(body.password),
        role: body.role ?? 'user',
      });
      auditAdmin(req, 'user_created', user, `rol ${body.role ?? 'user'}`);
      reply.code(201);
      return { user };
    } catch (err) {
      if (String(err).includes('UNIQUE')) throw conflict('Ese usuario ya existe');
      throw err;
    }
  });

  app.post('/api/admin/users/:id/password', { preHandler: requireAdmin }, async (req) => {
    const { id } = z.object({ id: z.string().min(8).max(64) }).parse(req.params);
    const { password } = z.object({ password: passwordSchema }).parse(req.body ?? {});

    const user = store.getUserById(id);
    if (!user) throw notFound('Usuario no encontrado');
    if (user.source === 'ldap') {
      throw badRequest('La contraseña de una cuenta LDAP se gestiona en el directorio');
    }

    store.setPassword(id, await hashPasswordAsync(password));
    store.deleteUserSessions(id);
    store.clearLoginFailures(user.username);
    auditAdmin(req, 'password_reset', user);
    return { ok: true };
  });

  // Concede o retira el rol de administrador, también a cuentas LDAP.
  app.patch('/api/admin/users/:id/role', { preHandler: requireAdmin }, async (req) => {
    const { id } = z.object({ id: z.string().min(8).max(64) }).parse(req.params);
    const { role } = z.object({ role: z.enum(['admin', 'user']) }).parse(req.body ?? {});

    if (id === req.auth!.user.id) throw badRequest('No puedes cambiar tu propio rol');

    const target = store.getUserById(id);
    if (!target) throw notFound('Usuario no encontrado');
    if (target.role === role) return { user: target };
    if (
      target.role === 'admin' &&
      !target.disabled &&
      role === 'user' &&
      store.countAdmins() <= 1
    ) {
      throw badRequest('Debe existir al menos un administrador activo');
    }

    store.setRole(id, role);
    auditAdmin(req, 'role_changed', target, `rol ${role}`);
    return { user: store.getUserById(id)! };
  });

  // Activa o desactiva los asistentes para un usuario común. Por defecto están
  // desactivados: solo ve y usa asistentes si un administrador se los asigna.
  app.patch('/api/admin/users/:id/assistants', { preHandler: requireAdmin }, async (req) => {
    const { id } = idSchema.parse(req.params);
    const { enabled } = z.object({ enabled: z.boolean() }).parse(req.body ?? {});
    const target = store.getUserById(id);
    if (!target) throw notFound('Usuario no encontrado');
    if (target.role === 'admin' && !enabled) {
      throw badRequest('Los administradores siempre tienen los asistentes activados');
    }
    if (target.role !== 'admin' && target.assistantsEnabled === enabled) {
      return { user: target };
    }
    const user = store.setUserAssistants(id, enabled);
    auditAdmin(req, 'user_assistants_changed', target, enabled ? 'activado' : 'desactivado');
    return { user: user! };
  });

  // Desactiva o reactiva una cuenta. Al desactivar se cierran todas sus
  // sesiones y no puede iniciar sesión aunque la contraseña sea correcta.
  app.patch('/api/admin/users/:id/disabled', { preHandler: requireAdmin }, async (req) => {
    const { id } = idSchema.parse(req.params);
    const { disabled } = z.object({ disabled: z.boolean() }).parse(req.body ?? {});

    if (id === req.auth!.user.id && disabled)
      throw badRequest('No puedes desactivar tu propia cuenta');

    const target = store.getUserById(id);
    if (!target) throw notFound('Usuario no encontrado');
    if (target.disabled === disabled) return { user: target };
    if (target.role === 'admin' && disabled && store.countAdmins() <= 1) {
      throw badRequest('Debe existir al menos un administrador activo');
    }

    const user = store.setUserDisabled(id, disabled);
    auditAdmin(req, disabled ? 'user_disabled' : 'user_enabled', target);
    return { user: user! };
  });

  // Quita el bloqueo por fallos de login de una cuenta.
  app.post('/api/admin/users/:id/unlock', { preHandler: requireAdmin }, async (req) => {
    const { id } = idSchema.parse(req.params);
    const target = store.getUserById(id);
    if (!target) throw notFound('Usuario no encontrado');
    store.unlockLogin(target.username);
    auditAdmin(req, 'account_unlock', target);
    return { ok: true };
  });

  // Restablece el segundo factor de una cuenta. Si el administrador pierde su
  // dispositivo, otro administrador puede volver a forzar el enrolamiento.
  app.delete('/api/admin/users/:id/mfa', { preHandler: requireAdmin }, async (req) => {
    const { id } = idSchema.parse(req.params);
    if (id === req.auth!.user.id) {
      throw badRequest(
        'No puedes restablecer tu propio MFA desde aquí; pide a otro administrador que lo haga',
      );
    }
    const target = store.getUserById(id);
    if (!target) throw notFound('Usuario no encontrado');
    if (!target.mfaEnabled) return { user: target };
    store.clearTotpSecret(id);
    auditAdmin(req, 'mfa_reset', target);
    return { user: store.getUserById(id)! };
  });

  // Últimos hechos de seguridad. Solo administradores.
  app.get('/api/admin/audit', { preHandler: requireAdmin }, async (req) => {
    const query = z
      .object({ limit: z.coerce.number().int().min(1).max(1000).optional() })
      .parse(req.query ?? {});
    return { entries: store.listAudit(query.limit ?? 300) };
  });

  app.delete('/api/admin/users/:id', { preHandler: requireAdmin }, async (req, reply) => {
    const { id } = z.object({ id: z.string().min(8).max(64) }).parse(req.params);

    if (id === req.auth!.user.id) throw badRequest('No puedes eliminar tu propia cuenta');

    const target = store.getUserById(id);
    if (!target) throw notFound('Usuario no encontrado');
    if (target.role === 'admin' && !target.disabled && store.countAdmins() <= 1) {
      throw badRequest('Debe existir al menos un administrador activo');
    }

    const documents = store.listDocumentsForUser(id);
    auditAdmin(req, 'user_deleted', target);
    store.deleteUser(id);
    removeDocumentFiles(documents);
    reply.code(204);
  });
}
