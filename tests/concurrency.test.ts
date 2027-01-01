import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import assert from 'node:assert/strict';

let chatDelayMs = 0;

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
    req.resume();
    req.on('end', () => {
      const respond = () => {
        res.writeHead(200, { 'content-type': 'application/x-ndjson' });
        res.write(
          JSON.stringify({ message: { role: 'assistant', content: 'Respuesta de prueba.' } }) +
            '\n',
        );
        res.end(JSON.stringify({ done: true, done_reason: 'stop', eval_count: 3 }) + '\n');
      };
      if (chatDelayMs > 0) setTimeout(respond, chatDelayMs);
      else respond();
    });
    return;
  }
  res.statusCode = 404;
  res.end();
});

await new Promise<void>((resolve) => ollama.listen(0, '127.0.0.1', resolve));
const port = (ollama.address() as AddressInfo).port;

const dataDir = mkdtempSync(join(tmpdir(), 'localia-concurrency-'));
process.env.DATA_DIR = dataDir;
process.env.OLLAMA_URL = `http://127.0.0.1:${port}`;
process.env.LOG_LEVEL = 'silent';
process.env.NODE_ENV = 'test';
process.env.MAX_CONCURRENT_GENERATIONS = '1';

const { buildApp } = await import('../server/app.ts');
const { db } = await import('../server/db.ts');
const store = await import('../server/store.ts');
const { activeStreams } = await import('../server/routes/conversation-helpers.ts');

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

function json(res: { body: string }): Record<string, any> {
  return JSON.parse(res.body) as Record<string, any>;
}

const status = await app.inject({ method: 'GET', url: '/api/status' });
const csrf = readCookie(status.headers['set-cookie'], 'localia_csrf');
assert.ok(csrf);
const setup = await app.inject({
  method: 'POST',
  url: '/api/setup',
  headers: { cookie: `localia_csrf=${csrf}`, 'x-csrf-token': csrf },
  payload: { username: 'admin.concurrencia', password: 'secreto-concurrencia-123' },
});
assert.equal(setup.statusCode, 200, setup.body);
const session = readCookie(setup.headers['set-cookie'], 'localia_session');
const sessionCsrf = readCookie(setup.headers['set-cookie'], 'localia_csrf') ?? csrf;
assert.ok(session);
const headers = {
  cookie: `localia_session=${session}; localia_csrf=${sessionCsrf}`,
  'x-csrf-token': sessionCsrf,
};

const created = await app.inject({
  method: 'POST',
  url: '/api/conversations',
  headers,
  payload: { model: 'gemma4:e2b-it-qat' },
});
assert.equal(created.statusCode, 201, created.body);
const conversationId = json(created).conversation.id as string;

const tokenRes = await app.inject({
  method: 'POST',
  url: '/api/me/api-tokens',
  headers,
  payload: { name: 'integracion-concurrencia' },
});
assert.equal(tokenRes.statusCode, 201, tokenRes.body);
const auth = { authorization: `Bearer ${json(tokenRes).token as string}` };

test('el chat web devuelve 429 cuando se alcanza el límite global', async () => {
  activeStreams.add('otra-generacion-en-curso');
  try {
    const busy = await app.inject({
      method: 'POST',
      url: `/api/conversations/${conversationId}/messages`,
      headers,
      payload: { content: 'Hola' },
    });
    assert.equal(busy.statusCode, 429, busy.body);
    assert.match(busy.body, /ocupado/);
  } finally {
    activeStreams.delete('otra-generacion-en-curso');
  }

  const ok = await app.inject({
    method: 'POST',
    url: `/api/conversations/${conversationId}/messages`,
    headers,
    payload: { content: 'Hola de nuevo' },
  });
  assert.equal(ok.statusCode, 200, ok.body);
  assert.equal(activeStreams.size, 0);
});

test('la API compatible con OpenAI respeta el mismo límite global', async () => {
  activeStreams.add('otra-generacion-en-curso');
  try {
    const busy = await app.inject({
      method: 'POST',
      url: '/v1/chat/completions',
      headers: auth,
      payload: {
        model: 'gemma4:e2b-it-qat',
        messages: [{ role: 'user', content: 'Hola' }],
      },
    });
    assert.equal(busy.statusCode, 429, busy.body);
    assert.equal(json(busy).error.code, 'rate_limit_exceeded');
  } finally {
    activeStreams.delete('otra-generacion-en-curso');
  }

  const ok = await app.inject({
    method: 'POST',
    url: '/v1/chat/completions',
    headers: auth,
    payload: {
      model: 'gemma4:e2b-it-qat',
      messages: [{ role: 'user', content: 'Hola de nuevo' }],
    },
  });
  assert.equal(ok.statusCode, 200, ok.body);
  assert.equal(activeStreams.size, 0);
});

test('dos peticiones simultáneas a OpenAI no superan el límite global', async () => {
  chatDelayMs = 150;
  try {
    const payload = {
      model: 'gemma4:e2b-it-qat',
      messages: [{ role: 'user', content: 'Hola simultáneo' }],
    };
    const [first, second] = await Promise.all([
      app.inject({ method: 'POST', url: '/v1/chat/completions', headers: auth, payload }),
      app.inject({ method: 'POST', url: '/v1/chat/completions', headers: auth, payload }),
    ]);
    const codes = [first.statusCode, second.statusCode].sort((a, b) => a - b);
    assert.deepEqual(codes, [200, 429]);
    const rejected = first.statusCode === 429 ? first : second;
    assert.equal(json(rejected).error.code, 'rate_limit_exceeded');
    assert.equal(activeStreams.size, 0);
  } finally {
    chatDelayMs = 0;
  }
});
