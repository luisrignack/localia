import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { hashPassword } from '../auth.ts';
import { requireAdmin } from '../security.ts';
import * as store from '../store.ts';
import { badRequest, conflict, notFound } from '../errors.ts';
import { removeDocumentFiles } from '../documents/store.ts';

const usernameSchema = z
  .string()
  .trim()
  .min(3, 'El usuario debe tener al menos 3 caracteres')
  .max(32, 'El usuario no puede superar 32 caracteres')
  .regex(/^[a-zA-Z0-9._-]+$/, 'Solo se permiten letras, números, punto, guion y guion bajo');

const passwordSchema = z.string().min(8, 'La contraseña debe tener al menos 8 caracteres').max(200);

export default async function adminRoutes(app: FastifyInstance): Promise<void> {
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
        passwordHash: hashPassword(body.password),
        role: body.role ?? 'user',
      });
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

    if (!store.getUserById(id)) throw notFound('Usuario no encontrado');

    store.setPassword(id, hashPassword(password));
    store.deleteUserSessions(id);
    return { ok: true };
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
    store.deleteUser(id);
    removeDocumentFiles(documents);
    reply.code(204);
  });
}
