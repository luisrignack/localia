import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import assert from 'node:assert/strict';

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
  if (req.url === '/api/generate') {
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ done: true }));
    return;
  }
  if (req.url === '/api/chat') {
    let raw = '';
    req.setEncoding('utf8');
    req.on('data', (chunk) => {
      raw += chunk;
    });
    req.on('end', () => {
      const body = JSON.parse(raw) as { messages: Array<{ content: string }> };
      const prompt = body.messages.at(-1)?.content ?? '';
      res.writeHead(200, { 'content-type': 'application/x-ndjson' });
      if (prompt.includes('FALLA-PARCIAL')) {
        res.write(
          JSON.stringify({
            message: { role: 'assistant', content: 'Respuesta parcial antes del corte.' },
          }) + '\n',
        );
        res.end('{linea json rota\n');
        return;
      }
      // Falla antes de producir texto: el NDJSON es inválido desde el inicio.
      res.end('{linea json rota\n');
    });
    return;
  }
  res.statusCode = 404;
  res.end();
});

await new Promise<void>((resolve) => ollama.listen(0, '127.0.0.1', resolve));
const port = (ollama.address() as AddressInfo).port;

const dataDir = mkdtempSync(join(tmpdir(), 'localia-openai-errors-'));
process.env.DATA_DIR = dataDir;
process.env.OLLAMA_URL = `http://127.0.0.1:${port}`;
process.env.LOG_LEVEL = 'silent';
process.env.NODE_ENV = 'test';

const { buildApp } = await import('../server/app.ts');
const { db } = await import('../server/db.ts');
const store = await import('../server/store.ts');

const app = await buildApp();
store.setAdminMfaRequired(false);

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

test('la API OpenAI conserva respuestas parciales y elimina conversaciones huérfanas', async () => {
  const status = await app.inject({ method: 'GET', url: '/api/status' });
  const csrf = readCookie(status.headers['set-cookie'], 'localia_csrf');
  assert.ok(csrf);
  const setup = await app.inject({
    method: 'POST',
    url: '/api/setup',
    headers: { cookie: `localia_csrf=${csrf}`, 'x-csrf-token': csrf },
    payload: { username: 'admin.errores', password: 'secreto-errores-123' },
  });
  assert.equal(setup.statusCode, 200, setup.body);
  const session = readCookie(setup.headers['set-cookie'], 'localia_session');
  const sessionCsrf = readCookie(setup.headers['set-cookie'], 'localia_csrf') ?? csrf;
  assert.ok(session);
  const adminHeaders = {
    cookie: `localia_session=${session}; localia_csrf=${sessionCsrf}`,
    'x-csrf-token': sessionCsrf,
  };

  const tokenRes = await app.inject({
    method: 'POST',
    url: '/api/me/api-tokens',
    headers: adminHeaders,
    payload: { name: 'integracion-errores' },
  });
  assert.equal(tokenRes.statusCode, 201, tokenRes.body);
  const auth = { authorization: `Bearer ${JSON.parse(tokenRes.body).token as string}` };
  const user = store.findUserByUsername('admin.errores');
  assert.ok(user);
  const before = store.listConversations(user.id).map((item) => item.id);

  const withoutText = await app.inject({
    method: 'POST',
    url: '/v1/chat/completions',
    headers: auth,
    payload: {
      model: 'gemma4:e2b-it-qat',
      messages: [{ role: 'user', content: 'FALLA-SIN-TEXTO' }],
    },
  });
  assert.equal(withoutText.statusCode, 502, withoutText.body);
  assert.deepEqual(
    store.listConversations(user.id).map((item) => item.id),
    before,
    'sin texto no queda una conversación huérfana',
  );

  const partial = await app.inject({
    method: 'POST',
    url: '/v1/chat/completions',
    headers: auth,
    payload: {
      model: 'gemma4:e2b-it-qat',
      stream: true,
      messages: [{ role: 'user', content: 'FALLA-PARCIAL' }],
    },
  });
  assert.equal(partial.statusCode, 200, partial.body);
  assert.match(partial.body, /Respuesta parcial antes del corte\./);
  assert.match(partial.body, /"error"/);
  assert.match(partial.body, /data: \[DONE\]/);

  const created = store
    .listConversations(user.id)
    .find((conversation) => !before.includes(conversation.id));
  assert.ok(created, 'la conversación con respuesta parcial se conserva');
  const messages = store.listMessages(created.id);
  assert.equal(messages.length, 2);
  assert.equal(messages[1].role, 'assistant');
  assert.equal(messages[1].content, 'Respuesta parcial antes del corte.');
  assert.equal(messages[1].stopped, true);
});
