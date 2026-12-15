import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import assert from 'node:assert/strict';

const dataDir = mkdtempSync(join(tmpdir(), 'localia-api-'));
process.env.DATA_DIR = dataDir;
process.env.OLLAMA_URL = 'http://127.0.0.1:9';
process.env.LOG_LEVEL = 'silent';
process.env.NODE_ENV = 'test';

const { buildApp } = await import('../server/app.ts');
const { db } = await import('../server/db.ts');
const store = await import('../server/store.ts');
const { saveDocument, documentPath } = await import('../server/documents/store.ts');

const app = await buildApp();

after(async () => {
  await app.close();
  db.close();
  rmSync(dataDir, { recursive: true, force: true });
});

function readCookie(header: string | string[] | undefined, name: string): string | null {
  const list = Array.isArray(header) ? header : header ? [header] : [];
  for (const item of list) {
    const match = new RegExp(`(?:^|;\\s*)${name}=([^;]+)`).exec(item);
    if (match) return decodeURIComponent(match[1]);
  }
  return null;
}

function json(res: { body: string }): Record<string, any> {
  return JSON.parse(res.body) as Record<string, any>;
}

test('flujo completo de autenticación, permisos e historial', async () => {
  /* ---------------------------- alta inicial --------------------------- */

  const status = await app.inject({ method: 'GET', url: '/api/status' });
  assert.equal(status.statusCode, 200);
  assert.equal(json(status).setupRequired, true);
  assert.equal(json(status).authenticated, false);

  const csrf = readCookie(status.headers['set-cookie'], 'localia_csrf');
  assert.ok(csrf, 'status debe emitir la cookie CSRF');

  const setup = await app.inject({
    method: 'POST',
    url: '/api/setup',
    headers: { cookie: `localia_csrf=${csrf}`, 'x-csrf-token': csrf! },
    payload: { username: 'admin', password: 'secreto-admin-123', displayName: 'Administradora' },
  });
  assert.equal(setup.statusCode, 200, setup.body);
  assert.equal(json(setup).user.role, 'admin');

  const adminSession = readCookie(setup.headers['set-cookie'], 'localia_session');
  const adminCsrf = readCookie(setup.headers['set-cookie'], 'localia_csrf');
  assert.ok(adminSession);
  assert.ok(adminCsrf);

  const adminCookies = `localia_session=${adminSession}; localia_csrf=${adminCsrf}`;
  const adminHeaders = { cookie: adminCookies, 'x-csrf-token': adminCsrf! };

  const me = await app.inject({ method: 'GET', url: '/api/me', headers: { cookie: adminCookies } });
  assert.equal(me.statusCode, 200);
  assert.equal(json(me).user.username, 'admin');

  /* ----------------------------- seguridad ----------------------------- */

  const noCsrf = await app.inject({
    method: 'POST',
    url: '/api/conversations',
    headers: { cookie: adminCookies },
    payload: { model: 'gemma4:e2b-it-qat' },
  });
  assert.equal(noCsrf.statusCode, 403);

  const badOrigin = await app.inject({
    method: 'GET',
    url: '/api/status',
    headers: { origin: 'http://evil.example' },
  });
  assert.equal(badOrigin.statusCode, 403);

  const anonymous = await app.inject({
    method: 'GET',
    url: '/api/conversations',
    headers: { cookie: `localia_csrf=${adminCsrf}` },
  });
  assert.equal(anonymous.statusCode, 401);

  const badModel = await app.inject({
    method: 'POST',
    url: '/api/conversations',
    headers: adminHeaders,
    payload: { model: 'qwen3:8b' },
  });
  assert.equal(badModel.statusCode, 400);

  /* --------------------------- conversaciones -------------------------- */

  const created = await app.inject({
    method: 'POST',
    url: '/api/conversations',
    headers: adminHeaders,
    payload: { model: 'gemma4:e2b-it-qat', temperature: 0.5, numCtx: 4096 },
  });
  assert.equal(created.statusCode, 201, created.body);
  const conversation = json(created).conversation;
  assert.equal(conversation.model, 'gemma4:e2b-it-qat');
  assert.equal(conversation.temperature, 0.5);
  assert.equal(conversation.numCtx, 4096);

  store.addMessage({ conversationId: conversation.id, role: 'user', content: 'Háblame de la sucesión de Fibonacci' });

  const adminId = json(setup).user.id;
  const assistantMessage = store.addMessage({
    conversationId: conversation.id,
    role: 'assistant',
    content: 'La sucesión de Fibonacci empieza por 0, 1, 1, 2, 3…',
    model: conversation.model,
  });
  const savedDocument = saveDocument({
    userId: adminId,
    conversationId: conversation.id,
    messageId: assistantMessage.id,
    kind: 'docx',
    buffer: Buffer.from('contenido-de-prueba'),
    title: 'Sucesión de Fibonacci',
  });
  assert.ok(existsSync(documentPath(savedDocument.id, 'docx')));

  const download = await app.inject({
    method: 'GET',
    url: savedDocument.url,
    headers: { cookie: adminCookies },
  });
  assert.equal(download.statusCode, 200);
  assert.match(download.headers['content-type'] as string, /wordprocessingml/);
  assert.match(download.headers['content-disposition'] as string, /attachment; filename="sucesion-de-fibonacci.docx"/);
  assert.equal(download.rawPayload.length, savedDocument.bytes);

  const withDocument = await app.inject({
    method: 'GET',
    url: `/api/conversations/${conversation.id}`,
    headers: { cookie: adminCookies },
  });
  assert.equal(withDocument.statusCode, 200);
  const attached = json(withDocument).messages.find((message: any) => message.id === assistantMessage.id);
  assert.equal(attached.document.id, savedDocument.id);
  assert.equal(attached.document.kind, 'docx');

  const convertible = store.addMessage({
    conversationId: conversation.id,
    role: 'assistant',
    content: '# Resumen\n\n## Datos\n\n- Uno\n- Dos\n\nLa conversión debe funcionar sin llamar a Ollama.',
    model: conversation.model,
  });

  const convert = await app.inject({
    method: 'POST',
    url: `/api/conversations/${conversation.id}/messages/${convertible.id}/document`,
    headers: adminHeaders,
    payload: { kind: 'pptx' },
  });
  assert.equal(convert.statusCode, 200, convert.body);
  const converted = json(convert).document;
  assert.equal(json(convert).created, true);
  assert.equal(converted.kind, 'pptx');
  assert.equal(converted.messageId, convertible.id);
  assert.ok(existsSync(documentPath(converted.id, 'pptx')));

  const convertAgain = await app.inject({
    method: 'POST',
    url: `/api/conversations/${conversation.id}/messages/${convertible.id}/document`,
    headers: adminHeaders,
    payload: { kind: 'pptx' },
  });
  assert.equal(convertAgain.statusCode, 200);
  assert.equal(json(convertAgain).created, false);
  assert.equal(json(convertAgain).document.id, converted.id);

  const convertSwitch = await app.inject({
    method: 'POST',
    url: `/api/conversations/${conversation.id}/messages/${convertible.id}/document`,
    headers: adminHeaders,
    payload: { kind: 'docx' },
  });
  assert.equal(convertSwitch.statusCode, 200);
  assert.equal(json(convertSwitch).created, true);
  assert.equal(json(convertSwitch).document.kind, 'docx');
  assert.equal(existsSync(documentPath(converted.id, 'pptx')), false, 'el formato anterior se elimina');

  const convertUser = await app.inject({
    method: 'POST',
    url: `/api/conversations/${conversation.id}/messages/${convertible.id}/document`,
    headers: adminHeaders,
    payload: { kind: 'pdf' },
  });
  assert.equal(convertUser.statusCode, 400);

  const search = await app.inject({
    method: 'GET',
    url: '/api/conversations?q=Fibonacci',
    headers: { cookie: adminCookies },
  });
  assert.equal(search.statusCode, 200);
  assert.equal(json(search).conversations.length, 1);
  assert.match(json(search).conversations[0].preview, /Fibonacci/);

  const exportMd = await app.inject({
    method: 'GET',
    url: `/api/conversations/${conversation.id}/export?format=md`,
    headers: { cookie: adminCookies },
  });
  assert.equal(exportMd.statusCode, 200);
  assert.match(exportMd.headers['content-type'] as string, /text\/markdown/);
  assert.match(exportMd.body, /Fibonacci/);

  /* --------------------------- enlaces públicos ------------------------- */

  const share = await app.inject({
    method: 'POST',
    url: `/api/conversations/${conversation.id}/share`,
    headers: adminHeaders,
  });
  assert.equal(share.statusCode, 200, share.body);
  const shareToken = json(share).token as string;
  assert.ok(shareToken.length >= 16);
  assert.equal(json(share).conversation.shareToken, shareToken);

  // Volver a compartir reutiliza el mismo enlace.
  const shareAgain = await app.inject({
    method: 'POST',
    url: `/api/conversations/${conversation.id}/share`,
    headers: adminHeaders,
  });
  assert.equal(shareAgain.statusCode, 200);
  assert.equal(json(shareAgain).token, shareToken);

  // Lectura pública sin sesión ni CSRF.
  const publicView = await app.inject({ method: 'GET', url: `/api/shared/${shareToken}` });
  assert.equal(publicView.statusCode, 200, publicView.body);
  assert.equal(json(publicView).conversation.title, conversation.title);
  assert.equal(json(publicView).messages.length, 3);
  assert.equal(json(publicView).messages[0].content, 'Háblame de la sucesión de Fibonacci');
  assert.equal(
    json(publicView).messages.find((message: any) => message.id === assistantMessage.id).document,
    undefined,
    'el enlace público no expone documentos privados'
  );
  assert.equal(publicView.headers['x-robots-tag'], 'noindex, nofollow');

  const invalidShare = await app.inject({
    method: 'GET',
    url: '/api/shared/token-invalido-1234567890',
  });
  assert.equal(invalidShare.statusCode, 404);

  const chatDown = await app.inject({
    method: 'POST',
    url: `/api/conversations/${conversation.id}/messages`,
    headers: adminHeaders,
    payload: { content: 'hola' },
  });
  assert.equal(chatDown.statusCode, 503);

  /* ------------------------------ usuarios ----------------------------- */

  const bob = await app.inject({
    method: 'POST',
    url: '/api/admin/users',
    headers: adminHeaders,
    payload: { username: 'bob', password: 'secreto-bob-123', displayName: 'Bob' },
  });
  assert.equal(bob.statusCode, 201, bob.body);
  assert.equal(json(bob).user.role, 'user');
  const bobId = json(bob).user.id;

  const login = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    headers: { cookie: `localia_csrf=${adminCsrf}`, 'x-csrf-token': adminCsrf! },
    payload: { username: 'bob', password: 'secreto-bob-123' },
  });
  assert.equal(login.statusCode, 200, login.body);
  const bobSession = readCookie(login.headers['set-cookie'], 'localia_session');
  const bobCsrf = readCookie(login.headers['set-cookie'], 'localia_csrf');
  const bobCookies = `localia_session=${bobSession}; localia_csrf=${bobCsrf}`;

  const forbidden = await app.inject({
    method: 'GET',
    url: '/api/admin/users',
    headers: { cookie: bobCookies },
  });
  assert.equal(forbidden.statusCode, 403);

  const foreign = await app.inject({
    method: 'GET',
    url: `/api/conversations/${conversation.id}`,
    headers: { cookie: bobCookies },
  });
  assert.equal(foreign.statusCode, 404);

  const foreignDocument = await app.inject({
    method: 'GET',
    url: savedDocument.url,
    headers: { cookie: bobCookies },
  });
  assert.equal(foreignDocument.statusCode, 404);

  const foreignConvert = await app.inject({
    method: 'POST',
    url: `/api/conversations/${conversation.id}/messages/${convertible.id}/document`,
    headers: { cookie: bobCookies, 'x-csrf-token': bobCsrf! },
    payload: { kind: 'docx' },
  });
  assert.equal(foreignConvert.statusCode, 404);

  const users = await app.inject({ method: 'GET', url: '/api/admin/users', headers: { cookie: adminCookies } });
  assert.equal(users.statusCode, 200);
  assert.equal(json(users).users.length, 2);

  const resetBob = await app.inject({
    method: 'POST',
    url: `/api/admin/users/${bobId}/password`,
    headers: adminHeaders,
    payload: { password: 'nueva-clave-bob' },
  });
  assert.equal(resetBob.statusCode, 200);

  const stale = await app.inject({ method: 'GET', url: '/api/me', headers: { cookie: bobCookies } });
  assert.equal(stale.statusCode, 401, 'cambiar la contraseña invalida las sesiones');

  /* ------------------------------- roles ------------------------------- */

  const selfDemote = await app.inject({
    method: 'PATCH',
    url: `/api/admin/users/${adminId}/role`,
    headers: adminHeaders,
    payload: { role: 'user' },
  });
  assert.equal(selfDemote.statusCode, 400, 'nadie puede quitarse su propio rol');

  const promote = await app.inject({
    method: 'PATCH',
    url: `/api/admin/users/${bobId}/role`,
    headers: adminHeaders,
    payload: { role: 'admin' },
  });
  assert.equal(promote.statusCode, 200, promote.body);
  assert.equal(json(promote).user.role, 'admin');

  const demote = await app.inject({
    method: 'PATCH',
    url: `/api/admin/users/${bobId}/role`,
    headers: adminHeaders,
    payload: { role: 'user' },
  });
  assert.equal(demote.statusCode, 200, demote.body);
  assert.equal(json(demote).user.role, 'user');

  /* ------------------------------- LDAP -------------------------------- */

  const ldapUser = store.upsertLdapUser({
    username: 'ldap.prueba',
    displayName: 'Usuario LDAP',
    email: 'ldap.prueba@etecsa.cu',
  });
  assert.equal(ldapUser.source, 'ldap');
  assert.equal(ldapUser.role, 'user', 'las cuentas LDAP nacen como usuario común');

  const ldapPromote = await app.inject({
    method: 'PATCH',
    url: `/api/admin/users/${ldapUser.id}/role`,
    headers: adminHeaders,
    payload: { role: 'admin' },
  });
  assert.equal(ldapPromote.statusCode, 200, ldapPromote.body);
  assert.equal(json(ldapPromote).user.role, 'admin');
  assert.equal(json(ldapPromote).user.source, 'ldap');

  const ldapReset = await app.inject({
    method: 'POST',
    url: `/api/admin/users/${ldapUser.id}/password`,
    headers: adminHeaders,
    payload: { password: 'no-debe-poder-123' },
  });
  assert.equal(ldapReset.statusCode, 400, 'la contraseña LDAP se gestiona en el directorio');

  // Con LDAP deshabilitado no hay forma de entrar con una cuenta del directorio.
  const ldapLogin = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    headers: { cookie: `localia_csrf=${adminCsrf}`, 'x-csrf-token': adminCsrf! },
    payload: { username: 'ldap.prueba', password: 'cualquiera' },
  });
  assert.equal(ldapLogin.statusCode, 401);

  const remove = await app.inject({
    method: 'DELETE',
    url: `/api/conversations/${conversation.id}`,
    headers: adminHeaders,
  });
  assert.equal(remove.statusCode, 204);
  assert.equal(existsSync(documentPath(savedDocument.id, 'docx')), false);
  assert.equal(existsSync(documentPath(json(convertSwitch).document.id, 'docx')), false);

  const goneDocument = await app.inject({
    method: 'GET',
    url: savedDocument.url,
    headers: { cookie: adminCookies },
  });
  assert.equal(goneDocument.statusCode, 404);

  const gone = await app.inject({
    method: 'GET',
    url: `/api/conversations/${conversation.id}`,
    headers: { cookie: adminCookies },
  });
  assert.equal(gone.statusCode, 404);
});

test('renueva la sesión deslizante y reemite las cookies', async () => {
  const { createSession, hashPassword } = await import('../server/auth.ts');
  const user = store.createUser({
    username: 'renovacion',
    displayName: 'Renovación',
    passwordHash: hashPassword('secreto-renovacion'),
    role: 'user',
  });
  const session = createSession(user.id, null, null);
  const row = db.prepare('SELECT id FROM sessions WHERE user_id = ?').get(user.id) as {
    id: string;
  };

  // Deja la sesión a punto de caducar para forzar la renovación.
  db.prepare('UPDATE sessions SET expires_at = ? WHERE id = ?').run(
    new Date(Date.now() + 60_000).toISOString(),
    row.id
  );

  const res = await app.inject({
    method: 'GET',
    url: '/api/me',
    headers: {
      cookie: `localia_session=${session.token}; localia_csrf=csrf-renovacion`,
    },
  });
  assert.equal(res.statusCode, 200, res.body);
  assert.equal(readCookie(res.headers['set-cookie'], 'localia_session'), session.token);
  assert.equal(readCookie(res.headers['set-cookie'], 'localia_csrf'), 'csrf-renovacion');

  const updated = db.prepare('SELECT expires_at FROM sessions WHERE id = ?').get(row.id) as {
    expires_at: string;
  };
  assert.ok(
    new Date(updated.expires_at).getTime() > Date.now() + 29 * 86_400_000,
    'la expiración debe extenderse casi por completo'
  );
});

test('el login limita los intentos fallidos', async () => {
  let limited = false;
  for (let i = 0; i < 15; i++) {
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: { cookie: 'localia_csrf=test', 'x-csrf-token': 'test' },
      payload: { username: 'nadie', password: 'intento-fallido' },
    });
    if (res.statusCode === 429) {
      limited = true;
      break;
    }
    assert.equal(res.statusCode, 401);
  }
  assert.equal(limited, true);
});
