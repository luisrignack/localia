import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { assistantTone } from '../src/lib/assistantLayout.ts';

const dataDir = mkdtempSync(join(tmpdir(), 'localia-assistants-'));
process.env.DATA_DIR = dataDir;
process.env.OLLAMA_URL = 'http://127.0.0.1:9';
process.env.LOG_LEVEL = 'silent';
process.env.NODE_ENV = 'test';
process.env.MAX_USER_CONTEXT = '4096';
process.env.DEFAULT_USER_MODEL = 'gemma4:e2b-it-qat';

const { buildApp } = await import('../server/app.ts');
const { db } = await import('../server/db.ts');
const store = await import('../server/store.ts');

const app = await buildApp();
// Flujo MFA cubierto en mfa.test.ts.
store.setAdminMfaRequired(false);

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

const headersFor = (session: string, csrf: string) => ({
  cookie: `localia_session=${session}; localia_csrf=${csrf}`,
  'x-csrf-token': csrf,
});

/* ------------------------- alta de administrador ------------------------ */

const status = await app.inject({ method: 'GET', url: '/api/status' });
const csrf = readCookie(status.headers['set-cookie'], 'localia_csrf');
assert.ok(csrf);

const setup = await app.inject({
  method: 'POST',
  url: '/api/setup',
  headers: { cookie: `localia_csrf=${csrf}`, 'x-csrf-token': csrf! },
  payload: { username: 'admin', password: 'secreto-admin-123', displayName: 'Admin' },
});
assert.equal(setup.statusCode, 200, setup.body);
const adminId = json(setup).user.id as string;
const adminSession = readCookie(setup.headers['set-cookie'], 'localia_session');
const adminCsrf = readCookie(setup.headers['set-cookie'], 'localia_csrf') ?? csrf;
assert.ok(adminSession);
const adminHeaders = headersFor(adminSession, adminCsrf);

/* --------------------------- usuario común --------------------------- */

const createdUser = await app.inject({
  method: 'POST',
  url: '/api/admin/users',
  headers: adminHeaders,
  payload: { username: 'operador', password: 'secreto-operador-123', displayName: 'Operador' },
});
assert.equal(createdUser.statusCode, 201, createdUser.body);
const userId = json(createdUser).user.id as string;

const userLogin = await app.inject({
  method: 'POST',
  url: '/api/auth/login',
  headers: { cookie: `localia_csrf=${csrf}`, 'x-csrf-token': csrf! },
  payload: { username: 'operador', password: 'secreto-operador-123' },
});
assert.equal(userLogin.statusCode, 200, userLogin.body);
const userSession = readCookie(userLogin.headers['set-cookie'], 'localia_session');
const userCsrf = readCookie(userLogin.headers['set-cookie'], 'localia_csrf') ?? csrf;
assert.ok(userSession);
const userHeaders = headersFor(userSession, userCsrf);

test('por defecto los usuarios comunes no ven asistentes hasta que un admin los asigna', async () => {
  const initialList = await app.inject({
    method: 'GET',
    url: '/api/assistants',
    headers: userHeaders,
  });
  assert.equal(initialList.statusCode, 200, initialList.body);
  assert.equal(json(initialList).enabled, false);
  assert.deepEqual(json(initialList).assistants, []);

  const deniedCreate = await app.inject({
    method: 'POST',
    url: '/api/assistants',
    headers: userHeaders,
    payload: { name: 'Sin permiso', model: 'gemma4:e2b-it-qat' },
  });
  assert.equal(deniedCreate.statusCode, 403, deniedCreate.body);
  assert.match(json(deniedCreate).error, /no están activados/);

  // El administrador sí tiene los asistentes siempre activados.
  const adminList = await app.inject({
    method: 'GET',
    url: '/api/assistants',
    headers: adminHeaders,
  });
  assert.equal(adminList.statusCode, 200, adminList.body);
  assert.equal(json(adminList).enabled, true);
  const seed = (json(adminList).assistants as Array<Record<string, any>>).find(
    (item) => item.name === 'Experto en Kubernetes',
  );
  assert.ok(seed);

  // Un usuario común no puede activarse los asistentes a sí mismo ni a otro.
  const selfEnable = await app.inject({
    method: 'PATCH',
    url: `/api/admin/users/${userId}/assistants`,
    headers: userHeaders,
    payload: { enabled: true },
  });
  assert.equal(selfEnable.statusCode, 403, selfEnable.body);

  const deniedUse = await app.inject({
    method: 'POST',
    url: `/api/assistants/${seed.id}/conversations`,
    headers: userHeaders,
  });
  assert.equal(deniedUse.statusCode, 403, deniedUse.body);

  // El administrador asigna los asistentes al usuario común.
  const enabled = await app.inject({
    method: 'PATCH',
    url: `/api/admin/users/${userId}/assistants`,
    headers: adminHeaders,
    payload: { enabled: true },
  });
  assert.equal(enabled.statusCode, 200, enabled.body);
  assert.equal(json(enabled).user.assistantsEnabled, true);

  const assigned = await app.inject({
    method: 'GET',
    url: '/api/assistants',
    headers: userHeaders,
  });
  assert.equal(assigned.statusCode, 200, assigned.body);
  assert.equal(json(assigned).enabled, true);
  assert.ok(
    (json(assigned).assistants as Array<Record<string, any>>).some(
      (item) => item.name === 'Experto en Kubernetes',
    ),
  );
});

test('el asistente Experto en Kubernetes se siembra una vez y es visible para todos', async () => {
  const anonymous = await app.inject({ method: 'GET', url: '/api/assistants' });
  assert.equal(anonymous.statusCode, 401);

  for (const headers of [adminHeaders, userHeaders]) {
    const res = await app.inject({ method: 'GET', url: '/api/assistants', headers });
    assert.equal(res.statusCode, 200, res.body);
    const list = json(res).assistants as Array<Record<string, any>>;
    const k8s = list.find((item) => item.name === 'Experto en Kubernetes');
    assert.ok(k8s, 'el asistente sembrado aparece en la lista');
    assert.equal(k8s.visibility, 'global');
    assert.equal(k8s.ownerId, null);
    assert.equal(k8s.icon, 'boxes');
    assert.equal(k8s.model, 'gemma4:e2b-it-qat');
    assert.match(k8s.systemPrompt, /Kubernetes/);
  }

  // El marcador evita duplicarlo en cada arranque.
  const marker = db
    .prepare("SELECT value FROM app_settings WHERE key = 'assistant_seed_kubernetes_v1'")
    .get() as { value: string } | undefined;
  assert.equal(marker?.value, 'done');
});

test('los asistentes de tecnología se siembran una vez con su icono y tono cálido', async () => {
  const res = await app.inject({ method: 'GET', url: '/api/assistants', headers: userHeaders });
  assert.equal(res.statusCode, 200, res.body);
  const list = json(res).assistants as Array<Record<string, any>>;
  const expected = [
    ['Experto en Docker', 'container', 'docker'],
    ['Experto en Linux', 'terminal', 'linux'],
    ['Experto en Python', 'python', 'python'],
    ['Experto en Ansible', 'ansible', 'ansible'],
    ['Experto en PHP', 'php', 'php'],
    ['Experto en PostgreSQL', 'database', 'postgres'],
  ] as const;

  for (const [name, icon, tone] of expected) {
    const assistant = list.find((item) => item.name === name);
    assert.ok(assistant, `${name} debe existir`);
    assert.equal(assistant.visibility, 'global');
    assert.equal(assistant.ownerId, null);
    assert.equal(assistant.icon, icon);
    assert.equal(assistant.model, 'gemma4:e2b-it-qat');
    assert.ok(assistant.description.length > 0);
    assert.ok(assistant.systemPrompt.length > 0 && assistant.systemPrompt.length <= 8000);
    assert.equal(assistantTone(assistant as any), tone);
  }

  const marker = db
    .prepare("SELECT value FROM app_settings WHERE key = 'assistant_seed_stack_v1'")
    .get() as { value: string } | undefined;
  assert.equal(marker?.value, 'done');
});

test('el estilo de asistentes es global, solo lo cambia un admin y queda auditado', async () => {
  // Por defecto se usa la bandeja lateral (estilo 01).
  const initial = await app.inject({ method: 'GET', url: '/api/assistants', headers: userHeaders });
  assert.equal(initial.statusCode, 200, initial.body);
  assert.equal(json(initial).layout, 'sidebar');

  const adminGet = await app.inject({
    method: 'GET',
    url: '/api/admin/settings/assistant-layout',
    headers: adminHeaders,
  });
  assert.equal(adminGet.statusCode, 200, adminGet.body);
  assert.equal(json(adminGet).layout, 'sidebar');

  // Un usuario común no puede leer ni cambiar la configuración global.
  const userGet = await app.inject({
    method: 'GET',
    url: '/api/admin/settings/assistant-layout',
    headers: userHeaders,
  });
  assert.equal(userGet.statusCode, 403);
  const userPatch = await app.inject({
    method: 'PATCH',
    url: '/api/admin/settings/assistant-layout',
    headers: userHeaders,
    payload: { layout: 'dock' },
  });
  assert.equal(userPatch.statusCode, 403);

  // Un valor fuera del catálogo se rechaza.
  const invalid = await app.inject({
    method: 'PATCH',
    url: '/api/admin/settings/assistant-layout',
    headers: adminHeaders,
    payload: { layout: 'flotante-inventado' },
  });
  assert.equal(invalid.statusCode, 400, invalid.body);

  const changed = await app.inject({
    method: 'PATCH',
    url: '/api/admin/settings/assistant-layout',
    headers: adminHeaders,
    payload: { layout: 'dock' },
  });
  assert.equal(changed.statusCode, 200, changed.body);
  assert.equal(json(changed).layout, 'dock');

  // Todos los clientes reciben el estilo activo.
  const after = await app.inject({ method: 'GET', url: '/api/assistants', headers: userHeaders });
  assert.equal(json(after).layout, 'dock');
  const models = await app.inject({ method: 'GET', url: '/api/models', headers: userHeaders });
  assert.equal(models.statusCode, 200, models.body);
  assert.equal(json(models).assistantLayout, 'dock');

  const audit = await app.inject({
    method: 'GET',
    url: '/api/admin/audit?limit=100',
    headers: adminHeaders,
  });
  assert.equal(audit.statusCode, 200, audit.body);
  const entry = (json(audit).entries as Array<Record<string, any>>).find(
    (item) => item.event === 'assistant_layout_changed',
  );
  assert.ok(entry, 'el cambio de estilo queda en auditoría');
  assert.match(entry.detail, /sidebar → dock/);

  // Se restaura el estilo por defecto para el resto de pruebas.
  const restored = await app.inject({
    method: 'PATCH',
    url: '/api/admin/settings/assistant-layout',
    headers: adminHeaders,
    payload: { layout: 'sidebar' },
  });
  assert.equal(restored.statusCode, 200, restored.body);
  assert.equal(
    json(
      await app.inject({
        method: 'GET',
        url: '/api/admin/settings/assistant-layout',
        headers: adminHeaders,
      }),
    ).layout,
    'sidebar',
  );
});

test('permisos y reglas de rol al crear y editar asistentes', async () => {
  const listAdmin = json(
    await app.inject({ method: 'GET', url: '/api/assistants', headers: adminHeaders }),
  );
  const seed = (listAdmin.assistants as Array<Record<string, any>>).find(
    (item) => item.name === 'Experto en Kubernetes',
  );
  assert.ok(seed);

  // Un usuario común no puede publicar asistentes globales.
  const globalAsUser = await app.inject({
    method: 'POST',
    url: '/api/assistants',
    headers: userHeaders,
    payload: { name: 'Global pirata', model: 'gemma4:e2b-it-qat', visibility: 'global' },
  });
  assert.equal(globalAsUser.statusCode, 403, globalAsUser.body);

  // Un modelo fuera de MODEL_PATTERN se rechaza.
  const badModel = await app.inject({
    method: 'POST',
    url: '/api/assistants',
    headers: adminHeaders,
    payload: { name: 'Modelo raro', model: 'otro-modelo:latest' },
  });
  assert.equal(badModel.statusCode, 400, badModel.body);
  assert.equal(json(badModel).error, 'Modelo no permitido');

  // Un usuario común no puede superar su límite de contexto.
  const tooMuchContext = await app.inject({
    method: 'POST',
    url: '/api/assistants',
    headers: userHeaders,
    payload: { name: 'Contexto enorme', model: 'gemma4:e2b-it-qat', numCtx: 8192 },
  });
  assert.equal(tooMuchContext.statusCode, 400, tooMuchContext.body);

  // Aunque pida otro modelo, el asistente del usuario común usa el fijado.
  const created = await app.inject({
    method: 'POST',
    url: '/api/assistants',
    headers: userHeaders,
    payload: {
      name: 'Mi asistente',
      description: 'Prueba privada',
      systemPrompt: 'Responde en español.',
      model: 'gemma4:e4b-it-qat',
      numCtx: 2048,
      temperature: 0.3,
    },
  });
  assert.equal(created.statusCode, 201, created.body);
  const own = json(created).assistant;
  assert.equal(own.visibility, 'private');
  assert.equal(own.ownerId, userId);
  assert.equal(own.model, 'gemma4:e2b-it-qat');
  assert.equal(own.numCtx, 2048);

  // El privado de un usuario no lo ve el administrador ni se puede tocar.
  const adminList = json(
    await app.inject({ method: 'GET', url: '/api/assistants', headers: adminHeaders }),
  );
  assert.equal(
    (adminList.assistants as Array<{ id: string }>).some((item) => item.id === own.id),
    false,
  );
  const foreignEdit = await app.inject({
    method: 'PATCH',
    url: `/api/assistants/${own.id}`,
    headers: adminHeaders,
    payload: { name: 'Secuestrado' },
  });
  assert.equal(foreignEdit.statusCode, 404);

  // El dueño sí puede editarlo.
  const ownEdit = await app.inject({
    method: 'PATCH',
    url: `/api/assistants/${own.id}`,
    headers: userHeaders,
    payload: { name: 'Mi asistente editado' },
  });
  assert.equal(ownEdit.statusCode, 200, ownEdit.body);
  assert.equal(json(ownEdit).assistant.name, 'Mi asistente editado');

  // Un usuario común no puede editar ni borrar el global sembrado.
  const editSeed = await app.inject({
    method: 'PATCH',
    url: `/api/assistants/${seed.id}`,
    headers: userHeaders,
    payload: { name: 'Otro' },
  });
  assert.equal(editSeed.statusCode, 403);
  const deleteSeed = await app.inject({
    method: 'DELETE',
    url: `/api/assistants/${seed.id}`,
    headers: userHeaders,
  });
  assert.equal(deleteSeed.statusCode, 403);
});

test('crear conversación desde un asistente respeta modelo y contexto del rol', async () => {
  const list = json(
    await app.inject({ method: 'GET', url: '/api/assistants', headers: adminHeaders }),
  );
  const seed = (list.assistants as Array<Record<string, any>>).find(
    (item) => item.name === 'Experto en Kubernetes',
  );
  assert.ok(seed);

  // Usuario común: hereda prompt y temperatura, modelo fijado y contexto recortado.
  const asUser = await app.inject({
    method: 'POST',
    url: `/api/assistants/${seed.id}/conversations`,
    headers: userHeaders,
  });
  assert.equal(asUser.statusCode, 201, asUser.body);
  const userConversation = json(asUser).conversation;
  assert.equal(userConversation.assistantId, seed.id);
  assert.equal(userConversation.model, 'gemma4:e2b-it-qat');
  assert.equal(userConversation.numCtx, 4096);
  assert.equal(userConversation.temperature, 0.2);
  assert.match(userConversation.systemPrompt, /Kubernetes/);

  // Administrador: conserva el contexto completo del asistente.
  const asAdmin = await app.inject({
    method: 'POST',
    url: `/api/assistants/${seed.id}/conversations`,
    headers: adminHeaders,
  });
  assert.equal(asAdmin.statusCode, 201, asAdmin.body);
  assert.equal(json(asAdmin).conversation.numCtx, 8192);

  // Un administrador crea un global con contexto grande: al usuario común se le recorta.
  const adminGlobal = await app.inject({
    method: 'POST',
    url: '/api/assistants',
    headers: adminHeaders,
    payload: {
      name: 'Global grande',
      model: 'gemma4:e2b-it-qat',
      numCtx: 32768,
      visibility: 'global',
    },
  });
  assert.equal(adminGlobal.statusCode, 201, adminGlobal.body);
  const globalId = json(adminGlobal).assistant.id as string;

  const useGlobal = await app.inject({
    method: 'POST',
    url: `/api/assistants/${globalId}/conversations`,
    headers: userHeaders,
  });
  assert.equal(useGlobal.statusCode, 201, useGlobal.body);
  assert.equal(json(useGlobal).conversation.numCtx, 4096);

  // Si un admin lo pasa a privado, se lo queda él y deja de ser visible.
  const demoted = await app.inject({
    method: 'PATCH',
    url: `/api/assistants/${globalId}`,
    headers: adminHeaders,
    payload: { visibility: 'private' },
  });
  assert.equal(demoted.statusCode, 200, demoted.body);
  assert.equal(json(demoted).assistant.ownerId, adminId);

  const userList = json(
    await app.inject({ method: 'GET', url: '/api/assistants', headers: userHeaders }),
  );
  assert.equal(
    (userList.assistants as Array<{ id: string }>).some((item) => item.id === globalId),
    false,
  );
  const useHidden = await app.inject({
    method: 'POST',
    url: `/api/assistants/${globalId}/conversations`,
    headers: userHeaders,
  });
  assert.equal(useHidden.statusCode, 404);

  // Borrar un asistente no borra sus conversaciones ni el prompt ya aplicado.
  const tempAssistant = await app.inject({
    method: 'POST',
    url: '/api/assistants',
    headers: userHeaders,
    payload: {
      name: 'Temporal para borrar',
      systemPrompt: 'Instrucciones que deben sobrevivir a la conversación.',
      model: 'gemma4:e2b-it-qat',
    },
  });
  assert.equal(tempAssistant.statusCode, 201, tempAssistant.body);
  const tempId = json(tempAssistant).assistant.id as string;
  const ownConv = await app.inject({
    method: 'POST',
    url: `/api/assistants/${tempId}/conversations`,
    headers: userHeaders,
  });
  assert.equal(ownConv.statusCode, 201, ownConv.body);
  const convId = json(ownConv).conversation.id as string;
  assert.equal(json(ownConv).conversation.assistantId, tempId);

  const tempDelete = await app.inject({
    method: 'DELETE',
    url: `/api/assistants/${tempId}`,
    headers: userHeaders,
  });
  assert.equal(tempDelete.statusCode, 204, tempDelete.body);

  const stillThere = await app.inject({
    method: 'GET',
    url: `/api/conversations/${convId}`,
    headers: userHeaders,
  });
  assert.equal(stillThere.statusCode, 200, stillThere.body);
  assert.equal(json(stillThere).conversation.assistantId, null);
  assert.match(json(stillThere).conversation.systemPrompt, /deben sobrevivir/);

  const removed = await app.inject({
    method: 'DELETE',
    url: `/api/assistants/${globalId}`,
    headers: adminHeaders,
  });
  assert.equal(removed.statusCode, 204);
});

test('el uso y la gestión de asistentes queda en auditoría', async () => {
  const audit = await app.inject({
    method: 'GET',
    url: '/api/admin/audit?limit=100',
    headers: adminHeaders,
  });
  assert.equal(audit.statusCode, 200, audit.body);
  const events = (json(audit).entries as Array<{ event: string }>).map((entry) => entry.event);
  assert.ok(events.includes('assistant_created'));
  assert.ok(events.includes('assistant_updated'));
  assert.ok(events.includes('assistant_deleted'));
  assert.ok(events.includes('assistant_used'));

  // El dueño puede borrar su asistente privado.
  const list = json(
    await app.inject({ method: 'GET', url: '/api/assistants', headers: userHeaders }),
  );
  const privateOwn = (list.assistants as Array<Record<string, any>>).find(
    (item) => item.visibility === 'private',
  );
  if (privateOwn) {
    const remove = await app.inject({
      method: 'DELETE',
      url: `/api/assistants/${privateOwn.id}`,
      headers: userHeaders,
    });
    assert.equal(remove.statusCode, 204, remove.body);
  }
});

test('un administrador puede desactivar los asistentes a un usuario común', async () => {
  const disabled = await app.inject({
    method: 'PATCH',
    url: `/api/admin/users/${userId}/assistants`,
    headers: adminHeaders,
    payload: { enabled: false },
  });
  assert.equal(disabled.statusCode, 200, disabled.body);
  assert.equal(json(disabled).user.assistantsEnabled, false);

  const list = await app.inject({ method: 'GET', url: '/api/assistants', headers: userHeaders });
  assert.equal(list.statusCode, 200, list.body);
  assert.equal(json(list).enabled, false);
  assert.deepEqual(json(list).assistants, []);

  const deniedCreate = await app.inject({
    method: 'POST',
    url: '/api/assistants',
    headers: userHeaders,
    payload: { name: 'Otra vez sin permiso', model: 'gemma4:e2b-it-qat' },
  });
  assert.equal(deniedCreate.statusCode, 403, deniedCreate.body);

  const audit = await app.inject({
    method: 'GET',
    url: '/api/admin/audit?limit=100',
    headers: adminHeaders,
  });
  const events = (json(audit).entries as Array<{ event: string; detail?: string }>).filter(
    (entry) => entry.event === 'user_assistants_changed',
  );
  assert.ok(events.some((entry) => entry.detail === 'activado'));
  assert.ok(events.some((entry) => entry.detail === 'desactivado'));

  // Los administradores no pueden quedarse sin asistentes.
  const adminDisable = await app.inject({
    method: 'PATCH',
    url: `/api/admin/users/${adminId}/assistants`,
    headers: adminHeaders,
    payload: { enabled: false },
  });
  assert.equal(adminDisable.statusCode, 400, adminDisable.body);
});
