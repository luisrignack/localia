import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import assert from 'node:assert/strict';

const chatPayloads: any[] = [];
const ollama = createServer((req, res) => {
  if (req.url === '/api/version') {
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ version: '0.0.0-test' }));
    return;
  }
  if (req.url === '/api/tags') {
    res.setHeader('content-type', 'application/json');
    res.end(
      JSON.stringify({
        models: [
          {
            name: 'gemma4:e2b-it-qat',
            modified_at: '2026-01-01T00:00:00Z',
            size: 1024,
            details: { parameter_size: '2B', quantization_level: 'Q4' },
            capabilities: ['completion'],
          },
          {
            name: 'minico-m2:1.7b-q8_0',
            modified_at: '2026-01-01T00:00:00Z',
            size: 1024,
            details: { parameter_size: '1.7B', quantization_level: 'Q8_0', family: 'lfm3' },
            capabilities: ['completion', 'thinking', 'tools'],
          },
        ],
      }),
    );
    return;
  }
  if (req.url === '/api/ps') {
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ models: [] }));
    return;
  }
  if (req.url === '/api/chat') {
    let body = '';
    req.setEncoding('utf8');
    req.on('data', (chunk) => {
      body += chunk;
    });
    req.on('end', () => {
      try {
        chatPayloads.push(JSON.parse(body));
      } catch {
        chatPayloads.push(null);
      }
      res.writeHead(200, { 'content-type': 'application/x-ndjson' });
      res.write(
        JSON.stringify({
          message: { role: 'assistant', content: 'Hola desde la API. [Fuente: nota.txt]' },
        }) + '\n',
      );
      res.end(
        JSON.stringify({
          done: true,
          done_reason: 'stop',
          prompt_eval_count: 12,
          eval_count: 7,
        }) + '\n',
      );
    });
    return;
  }
  res.statusCode = 404;
  res.end();
});

await new Promise<void>((resolve) => ollama.listen(0, '127.0.0.1', resolve));
const ollamaPort = (ollama.address() as AddressInfo).port;

const dataDir = mkdtempSync(join(tmpdir(), 'localia-platform-'));
process.env.DATA_DIR = dataDir;
process.env.OLLAMA_URL = `http://127.0.0.1:${ollamaPort}`;
process.env.LOG_LEVEL = 'silent';
process.env.NODE_ENV = 'test';

const { buildApp } = await import('../server/app.ts');
const { db, SCHEMA_VERSION, listSchemaMigrations } = await import('../server/db.ts');
const store = await import('../server/store.ts');

const app = await buildApp();

after(async () => {
  await app.close();
  db.close();
  rmSync(dataDir, { recursive: true, force: true });
  await new Promise<void>((resolve) => ollama.close(() => resolve()));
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

const status = await app.inject({ method: 'GET', url: '/api/status' });
const csrf = readCookie(status.headers['set-cookie'], 'localia_csrf');
assert.ok(csrf);

const setup = await app.inject({
  method: 'POST',
  url: '/api/setup',
  headers: { cookie: `localia_csrf=${csrf}`, 'x-csrf-token': csrf! },
  payload: { username: 'admin.api', password: 'secreto-admin-123' },
});
assert.equal(setup.statusCode, 200, setup.body);
const session = readCookie(setup.headers['set-cookie'], 'localia_session');
const sessionCsrf = readCookie(setup.headers['set-cookie'], 'localia_csrf') ?? csrf;
assert.ok(session && sessionCsrf);
const adminCookies = `localia_session=${session}; localia_csrf=${sessionCsrf}`;
const adminHeaders = { cookie: adminCookies, 'x-csrf-token': sessionCsrf! };

test('las migraciones quedan versionadas en schema_migrations', () => {
  assert.equal(SCHEMA_VERSION, 9);
  const rows = db
    .prepare('SELECT version, name FROM schema_migrations ORDER BY version')
    .all() as Array<{ version: number; name: string }>;
  assert.equal(rows.length, SCHEMA_VERSION);
  assert.deepEqual(
    rows.map((row) => row.version),
    [1, 2, 3, 4, 5, 6, 7, 8, 9],
  );
  assert.equal(listSchemaMigrations().length, SCHEMA_VERSION);
});

test('tokens de API: crear, listar sin filtrar el secreto, revocar', async () => {
  const created = await app.inject({
    method: 'POST',
    url: '/api/me/api-tokens',
    headers: adminHeaders,
    payload: { name: 'pruebas' },
  });
  assert.equal(created.statusCode, 201, created.body);
  const token = json(created).token as string;
  assert.match(token, /^localia_/);

  const listed = await app.inject({
    method: 'GET',
    url: '/api/me/api-tokens',
    headers: { cookie: adminCookies },
  });
  assert.equal(listed.statusCode, 200);
  assert.equal(json(listed).tokens.length, 1);
  assert.ok(!listed.body.includes(token), 'el listado no debe devolver el token en claro');

  const unauthorized = await app.inject({ method: 'GET', url: '/v1/models' });
  assert.equal(unauthorized.statusCode, 401);
  assert.equal(json(unauthorized).error.code, 'missing_api_key');

  const bad = await app.inject({
    method: 'GET',
    url: '/v1/models',
    headers: { authorization: 'Bearer localia_invalido' },
  });
  assert.equal(bad.statusCode, 401);

  const models = await app.inject({
    method: 'GET',
    url: '/v1/models',
    headers: { authorization: `Bearer ${token}` },
  });
  assert.equal(models.statusCode, 200, models.body);
  assert.equal(json(models).data[0].id, 'gemma4:e2b-it-qat');
});

test('API compatible con OpenAI: chat no streaming, streaming, consumo y edición', async () => {
  const tokenRes = await app.inject({
    method: 'POST',
    url: '/api/me/api-tokens',
    headers: adminHeaders,
    payload: { name: 'integracion' },
  });
  const token = json(tokenRes).token as string;
  const auth = { authorization: `Bearer ${token}` };

  const completion = await app.inject({
    method: 'POST',
    url: '/v1/chat/completions',
    headers: auth,
    payload: {
      model: 'gemma4:e2b-it-qat',
      messages: [{ role: 'user', content: '¿Qué dice el archivo?' }],
    },
  });
  assert.equal(completion.statusCode, 200, completion.body);
  const data = json(completion);
  assert.equal(data.object, 'chat.completion');
  assert.match(data.choices[0].message.content, /Hola desde la API/);
  assert.equal(data.usage.prompt_tokens, 12);
  assert.equal(data.usage.completion_tokens, 7);

  const streaming = await app.inject({
    method: 'POST',
    url: '/v1/chat/completions',
    headers: auth,
    payload: {
      model: 'gemma4:e2b-it-qat',
      stream: true,
      messages: [{ role: 'user', content: 'Hola en streaming' }],
    },
  });
  assert.equal(streaming.statusCode, 200, streaming.body);
  assert.match(streaming.headers['content-type'] as string, /text\/event-stream/);
  assert.match(streaming.body, /chat\.completion\.chunk/);
  assert.match(streaming.body, /Hola desde la API/);
  assert.match(streaming.body, /data: \[DONE\]/);

  const usage = await app.inject({
    method: 'GET',
    url: '/api/admin/usage',
    headers: { cookie: adminCookies },
  });
  assert.equal(usage.statusCode, 200, usage.body);
  const summary = json(usage).usage;
  assert.equal(summary.totals.messages, 2);
  assert.equal(summary.totals.promptTokens, 24);
  assert.equal(summary.totals.completionTokens, 14);
  assert.equal(summary.byUser[0].username, 'admin.api');
  assert.equal(summary.byModel[0].model, 'gemma4:e2b-it-qat');

  const minico = await app.inject({
    method: 'POST',
    url: '/v1/chat/completions',
    headers: auth,
    payload: {
      model: 'minico-m2:1.7b-q8_0',
      messages: [{ role: 'user', content: 'Hola Minico' }],
    },
  });
  assert.equal(minico.statusCode, 200, minico.body);
  assert.equal(chatPayloads.at(-1)?.think, 'low');

  // Un modelo permitido por patrón pero no instalado responde 400 antes de
  // abrir SSE o crear una conversación.
  const apiUserId = store.listUsers().find((user) => user.username === 'admin.api')!.id;
  const conversationsBefore = store.listConversations(apiUserId).length;
  const missing = await app.inject({
    method: 'POST',
    url: '/v1/chat/completions',
    headers: auth,
    payload: {
      model: 'gemma4:no-instalado',
      stream: true,
      messages: [{ role: 'user', content: 'Hola' }],
    },
  });
  assert.equal(missing.statusCode, 400, missing.body);
  assert.match(json(missing).error.message, /no está instalado/);
  assert.equal(store.listConversations(apiUserId).length, conversationsBefore);

  // Editar un mensaje del usuario descarta los turnos posteriores.
  const userId = store.listUsers().find((user) => user.username === 'admin.api')!.id;
  const conversation = store.createConversation({
    userId,
    model: 'gemma4:e2b-it-qat',
  });
  const userMessage = store.addMessage({
    conversationId: conversation.id,
    role: 'user',
    content: 'primera versión',
  });
  const assistantMessage = store.addMessage({
    conversationId: conversation.id,
    role: 'assistant',
    content: 'respuesta antigua',
    model: 'gemma4:e2b-it-qat',
  });

  const edited = await app.inject({
    method: 'PATCH',
    url: `/api/conversations/${conversation.id}/messages/${userMessage.id}`,
    headers: adminHeaders,
    payload: { content: 'versión corregida' },
  });
  assert.equal(edited.statusCode, 200, edited.body);
  assert.equal(json(edited).message.content, 'versión corregida');
  assert.deepEqual(json(edited).deletedMessageIds, [assistantMessage.id]);
  assert.equal(store.listMessages(conversation.id).length, 1);

  const editAssistant = await app.inject({
    method: 'PATCH',
    url: `/api/conversations/${conversation.id}/messages/${userMessage.id}`,
    headers: adminHeaders,
    payload: { content: '' },
  });
  assert.equal(editAssistant.statusCode, 400);

  const revoke = await app.inject({
    method: 'DELETE',
    url: `/api/me/api-tokens/${json(tokenRes).apiToken.id}`,
    headers: adminHeaders,
  });
  assert.equal(revoke.statusCode, 204);
  const rejected = await app.inject({
    method: 'GET',
    url: '/v1/models',
    headers: auth,
  });
  assert.equal(rejected.statusCode, 401);
});
