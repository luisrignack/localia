import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { config } from '../config.ts';
import { hashPasswordAsync } from '../auth.ts';
import { requireAdmin } from '../security.ts';
import * as store from '../store.ts';
import { badRequest, conflict, notFound } from '../errors.ts';
import { removeDocumentFiles } from '../documents/store.ts';
import { isAllowedModel } from '../ollama.ts';

const usernameSchema = z
  .string()
  .trim()
  .min(3, 'El usuario debe tener al menos 3 caracteres')
  .max(32, 'El usuario no puede superar 32 caracteres')
  .regex(/^[a-zA-Z0-9._-]+$/, 'Solo se permiten letras, números, punto, guion y guion bajo');

const passwordSchema = z.string().min(8, 'La contraseña debe tener al menos 8 caracteres').max(200);

const idSchema = z.object({ id: z.string().min(8).max(64) });

function auditAdmin(req: any, event: store.AuditEvent, target: { id?: string | null; username?: string | null } | null, detail?: string): void {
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
    if (previous !== model) {
      store.setDefaultModel(model);
      auditAdmin(req, 'default_model_changed', null, `${previous} → ${model}`);
    }
    return { model };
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
    if (target.role === 'admin' && role === 'user' && store.countAdmins() <= 1) {
      throw badRequest('Debe existir al menos un administrador');
    }

    store.setRole(id, role);
    auditAdmin(req, 'role_changed', target, `rol ${role}`);
    return { user: store.getUserById(id)! };
  });

  // Desactiva o reactiva una cuenta. Al desactivar se cierran todas sus
  // sesiones y no puede iniciar sesión aunque la contraseña sea correcta.
  app.patch('/api/admin/users/:id/disabled', { preHandler: requireAdmin }, async (req) => {
    const { id } = idSchema.parse(req.params);
    const { disabled } = z.object({ disabled: z.boolean() }).parse(req.body ?? {});

    if (id === req.auth!.user.id && disabled) throw badRequest('No puedes desactivar tu propia cuenta');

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

  // Últimos hechos de seguridad. Solo administradores.
  app.get('/api/admin/audit', { preHandler: requireAdmin }, async (req) => {
    const query = z.object({ limit: z.coerce.number().int().min(1).max(1000).optional() }).parse(req.query ?? {});
    return { entries: store.listAudit(query.limit ?? 300) };
  });

  app.delete('/api/admin/users/:id', { preHandler: requireAdmin }, async (req, reply) => {
    const { id } = z.object({ id: z.string().min(8).max(64) }).parse(req.params);

    if (id === req.auth!.user.id) throw badRequest('No puedes eliminar tu propia cuenta');

    const target = store.getUserById(id);
    if (!target) throw notFound('Usuario no encontrado');
    if (target.role === 'admin' && store.countAdmins() <= 1) {
      throw badRequest('Debe existir al menos un administrador');
    }

    const documents = store.listDocumentsForUser(id);
    auditAdmin(req, 'user_deleted', target);
    store.deleteUser(id);
    removeDocumentFiles(documents);
    reply.code(204);
  });
}
