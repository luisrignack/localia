import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import assert from 'node:assert/strict';

// Ollama de mentira: responde a /api/tags, /api/ps, /api/version, /api/generate
// y /api/chat. Permite probar streaming SSE, descarga y orden de carga.
const calls: string[] = [];
const events: string[] = [];
const chatPayloads: any[] = [];
let loadedModels: string[] = [];

// Para probar la espera de una generación en curso: el modelo indicado retiene
// su respuesta hasta que la prueba llama a releaseHeldChat().
let heldModel: string | null = null;
let releaseHeldChat: (() => void) | null = null;
let heldChatStarted: (() => void) | null = null;

function waitForHeldChat(): Promise<void> {
  return new Promise<void>((resolve) => {
    heldChatStarted = resolve;
  });
}

function releaseHeld(): void {
  releaseHeldChat?.();
}

const ollama = createServer((req, res) => {
  calls.push(`${req.method} ${req.url}`);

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
            details: { parameter_size: '2B', quantization_level: 'Q4', family: 'gemma4' },
            capabilities: ['completion', 'thinking', 'vision'],
          },
          {
            name: 'gemma4:e4b-it-qat',
            modified_at: '2026-01-01T00:00:00Z',
            size: 1024,
            details: { parameter_size: '4B', quantization_level: 'Q4', family: 'gemma4' },
            capabilities: ['completion', 'thinking', 'vision'],
          },
          {
            name: 'gemma4:text-only',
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
    res.end(
      JSON.stringify({
        models: loadedModels.map((name) => ({
          name,
          expires_at: '2026-12-26T23:59:59Z',
          size_vram: 1024,
        })),
      }),
    );
    return;
  }

  if (req.url === '/api/generate') {
    let body = '';
    req.setEncoding('utf8');
    req.on('data', (chunk) => {
      body += chunk;
    });
    req.on('end', () => {
      let parsed: { model?: string; keep_alive?: number } = {};
      try {
        parsed = JSON.parse(body);
      } catch {
        /* cuerpo inválido */
      }
      events.push(`unload:${parsed.model}:${parsed.keep_alive}`);
      loadedModels = loadedModels.filter((name) => name !== parsed.model);
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ done: true, done_reason: 'unload' }));
    });
    return;
  }

  if (req.url === '/api/chat') {
    let body = '';
    req.setEncoding('utf8');
    req.on('data', (chunk) => {
      body += chunk;
    });
    req.on('end', async () => {
      let parsed: any = null;
      try {
        parsed = JSON.parse(body);
        chatPayloads.push(parsed);
      } catch {
        chatPayloads.push(null);
      }
      events.push(`chat:${parsed?.model}`);

      if (parsed?.model && parsed.model === heldModel) {
        heldChatStarted?.();
        await new Promise<void>((resolve) => {
          releaseHeldChat = resolve;
        });
      }

      res.writeHead(200, { 'content-type': 'application/x-ndjson' });
      res.write(JSON.stringify({ message: { role: 'assistant', thinking: 'pienso' } }) + '\n');
      res.write(JSON.stringify({ message: { role: 'assistant', content: '# Título\n\n' } }) + '\n');
      res.write(
        JSON.stringify({ message: { role: 'assistant', content: 'Texto de respuesta.' } }) + '\n',
      );
      res.end(JSON.stringify({ done: true, done_reason: 'stop', eval_count: 3 }) + '\n');
    });
    return;
  }

  res.statusCode = 404;
  res.end();
});

await new Promise<void>((resolve) => ollama.listen(0, '127.0.0.1', resolve));
const ollamaPort = (ollama.address() as AddressInfo).port;

const dataDir = mkdtempSync(join(tmpdir(), 'localia-stream-'));
process.env.DATA_DIR = dataDir;
process.env.OLLAMA_URL = `http://127.0.0.1:${ollamaPort}`;
process.env.LOG_LEVEL = 'silent';
process.env.NODE_ENV = 'test';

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
assert.ok(csrf, 'status debe emitir la cookie CSRF');

const setup = await app.inject({
  method: 'POST',
  url: '/api/setup',
  headers: { cookie: `localia_csrf=${csrf}`, 'x-csrf-token': csrf! },
  payload: { username: 'stream', password: 'secreto-stream-123', displayName: 'Stream' },
});
assert.equal(setup.statusCode, 200, setup.body);
assert.equal(json(setup).mfaRequired, undefined);

const session = readCookie(setup.headers['set-cookie'], 'localia_session');
const sessionCsrf = readCookie(setup.headers['set-cookie'], 'localia_csrf') ?? csrf;
assert.ok(session);
const cookies = `localia_session=${session}; localia_csrf=${sessionCsrf}`;
const headers = { cookie: cookies, 'x-csrf-token': sessionCsrf! };

const created = await app.inject({
  method: 'POST',
  url: '/api/conversations',
  headers,
  payload: { model: 'gemma4:e2b-it-qat' },
});
assert.equal(created.statusCode, 201, created.body);
const conversationId = json(created).conversation.id as string;

test('envía el razonamiento y el texto como eventos SSE y guarda la respuesta', async () => {
  const res = await app.inject({
    method: 'POST',
    url: `/api/conversations/${conversationId}/messages`,
    headers,
    payload: { content: 'Cuéntame algo' },
  });

  assert.equal(res.statusCode, 200, res.body);
  assert.match(res.headers['content-type'] as string, /text\/event-stream/);
  assert.match(res.body, /^event: meta$/m);
  assert.match(res.body, /^event: thinking$/m);
  assert.match(res.body, /^event: token$/m);
  assert.match(res.body, /^event: done$/m);
  assert.match(res.body, /"text":"pienso"/);
  assert.match(res.body, /"text":"Texto de respuesta\."/);

  const done = res.body.split('\n\n').find((block) => block.startsWith('event: done')) as string;
  const payload = JSON.parse(done.split('\ndata: ')[1]) as Record<string, any>;
  assert.equal(payload.stopped, false);
  assert.equal(payload.failed, null);
  assert.equal(payload.message.thinking, 'pienso');
  assert.equal(payload.message.content, '# Título\n\nTexto de respuesta.');

  const saved = store.listMessages(conversationId);
  assert.equal(saved.length, 2, 'se guardan la pregunta y la respuesta');
  assert.equal(saved[1].role, 'assistant');
  assert.equal(saved[1].model, 'gemma4:e2b-it-qat');
  assert.equal(chatPayloads.at(-1)?.think, true, 'Gemma 4 mantiene su nivel por defecto');
});

test('libera el modelo anterior antes de cargar el nuevo y emite las fases', async () => {
  loadedModels = ['gemma4:e4b-it-qat'];
  events.length = 0;

  const res = await app.inject({
    method: 'POST',
    url: `/api/conversations/${conversationId}/messages`,
    headers,
    payload: { content: 'Hola con el modelo nuevo' },
  });

  assert.equal(res.statusCode, 200, res.body);
  const unloadIndex = events.indexOf('unload:gemma4:e4b-it-qat:0');
  const chatIndex = events.indexOf('chat:gemma4:e2b-it-qat');
  assert.ok(unloadIndex >= 0, 'debe pedir la descarga del modelo anterior');
  assert.ok(chatIndex > unloadIndex, 'el chat nuevo no empieza hasta descargar el anterior');
  assert.deepEqual(loadedModels, [], 'el modelo anterior ya no está en /api/ps');

  const statuses = [...res.body.matchAll(/event: model-status\ndata: (.+)/g)].map((match) =>
    JSON.parse(match[1]),
  );
  assert.deepEqual(
    statuses.map((status) => status.phase),
    ['unloading', 'loading', 'ready'],
  );
  assert.equal(statuses[0].releasing, 'gemma4:e4b-it-qat');
  assert.equal(statuses[1].model, 'gemma4:e2b-it-qat');
  assert.equal(statuses[2].model, 'gemma4:e2b-it-qat');
});

test('espera a que termine una generación del modelo anterior antes de liberarlo', async () => {
  const createdA = await app.inject({
    method: 'POST',
    url: '/api/conversations',
    headers,
    payload: { model: 'gemma4:e4b-it-qat' },
  });
  assert.equal(createdA.statusCode, 201, createdA.body);
  const conversationA = json(createdA).conversation.id as string;

  const createdB = await app.inject({
    method: 'POST',
    url: '/api/conversations',
    headers,
    payload: { model: 'gemma4:e2b-it-qat' },
  });
  assert.equal(createdB.statusCode, 201, createdB.body);
  const conversationB = json(createdB).conversation.id as string;

  loadedModels = ['gemma4:e4b-it-qat'];
  events.length = 0;
  heldModel = 'gemma4:e4b-it-qat';
  releaseHeldChat = null;
  const held = waitForHeldChat();

  const first = app.inject({
    method: 'POST',
    url: `/api/conversations/${conversationA}/messages`,
    headers,
    payload: { content: 'Genera despacio con el modelo anterior' },
  });
  await held;

  const second = app.inject({
    method: 'POST',
    url: `/api/conversations/${conversationB}/messages`,
    headers,
    payload: { content: 'Ahora con el modelo nuevo' },
  });

  try {
    // Mientras la generación anterior sigue viva no se descarga ni se carga nada.
    await new Promise((resolve) => setTimeout(resolve, 80));
    assert.equal(events.filter((event) => event.startsWith('unload:')).length, 0);
    assert.equal(events.includes('chat:gemma4:e2b-it-qat'), false);

    releaseHeld();
    const [firstRes, secondRes] = await Promise.all([first, second]);
    assert.equal(firstRes.statusCode, 200, firstRes.body);
    assert.equal(secondRes.statusCode, 200, secondRes.body);

    const firstChat = events.indexOf('chat:gemma4:e4b-it-qat');
    const unload = events.indexOf('unload:gemma4:e4b-it-qat:0');
    const secondChat = events.indexOf('chat:gemma4:e2b-it-qat');
    assert.ok(firstChat >= 0 && unload > firstChat, 'primero termina la generación en curso');
    assert.ok(secondChat > unload, 'después se descarga y solo entonces se carga el nuevo');

    const statuses = [...secondRes.body.matchAll(/event: model-status\ndata: (.+)/g)].map((match) =>
      JSON.parse(match[1]),
    );
    assert.deepEqual(
      statuses.map((status) => status.phase),
      ['waiting', 'unloading', 'loading', 'ready'],
    );
    assert.equal(statuses[0].blocking, 'gemma4:e4b-it-qat');
  } finally {
    releaseHeld();
    heldModel = null;
    releaseHeldChat = null;
    heldChatStarted = null;
  }
});

test('cambiar el modelo por defecto del admin descarga el anterior de memoria', async () => {
  loadedModels = ['gemma4:e2b-it-qat'];
  events.length = 0;

  const res = await app.inject({
    method: 'PATCH',
    url: '/api/admin/settings/default-model',
    headers,
    payload: { model: 'gemma4:e4b-it-qat' },
  });
  assert.equal(res.statusCode, 200, res.body);
  assert.equal(json(res).model, 'gemma4:e4b-it-qat');
  assert.ok(events.includes('unload:gemma4:e2b-it-qat:0'));

  loadedModels = [];
  const restored = await app.inject({
    method: 'PATCH',
    url: '/api/admin/settings/default-model',
    headers,
    payload: { model: 'gemma4:e2b-it-qat' },
  });
  assert.equal(restored.statusCode, 200, restored.body);
});

test('Minico M2 usa esfuerzo de razonamiento bajo para no quedarse pensando', async () => {
  const created = await app.inject({
    method: 'POST',
    url: '/api/conversations',
    headers,
    payload: { model: 'minico-m2:1.7b-q8_0' },
  });
  assert.equal(created.statusCode, 201, created.body);
  const id = json(created).conversation.id as string;

  const res = await app.inject({
    method: 'POST',
    url: `/api/conversations/${id}/messages`,
    headers,
    payload: { content: 'Escribe un playbook de Ansible' },
  });
  assert.equal(res.statusCode, 200, res.body);
  assert.match(res.body, /^event: done$/m);
  assert.equal(chatPayloads.at(-1)?.think, 'low');
});

test('regenerar sin mensajes del usuario no borra el historial', async () => {
  const empty = store.createConversation({
    userId: json(setup).user.id,
    model: 'gemma4:e2b-it-qat',
  });
  const orphan = store.addMessage({
    conversationId: empty.id,
    role: 'assistant',
    content: 'Respuesta huérfana que no se debe borrar',
    model: 'gemma4:e2b-it-qat',
  });

  const res = await app.inject({
    method: 'POST',
    url: `/api/conversations/${empty.id}/messages`,
    headers,
    payload: { regenerate: true },
  });

  assert.equal(res.statusCode, 400, res.body);
  assert.ok(store.getMessageById(empty.id, orphan.id), 'el mensaje sigue guardado');
});

test('el listado recorta la vista previa y trata los comodines como texto', async () => {
  const long = store.createConversation({
    userId: json(setup).user.id,
    model: 'gemma4:e2b-it-qat',
  });
  store.addMessage({ conversationId: long.id, role: 'user', content: 'a'.repeat(5000) });

  const list = await app.inject({
    method: 'GET',
    url: '/api/conversations',
    headers: { cookie: cookies },
  });
  assert.equal(list.statusCode, 200);
  const preview = json(list).conversations.find((item: any) => item.id === long.id)
    .preview as string;
  assert.equal(preview.length, store.PREVIEW_CHARS);

  // '%' no debe comportarse como comodín de SQL.
  const wildcard = await app.inject({
    method: 'GET',
    url: '/api/conversations?q=%25',
    headers: { cookie: cookies },
  });
  assert.equal(wildcard.statusCode, 200);
  assert.equal(json(wildcard).conversations.length, 0);

  const literal = await app.inject({
    method: 'GET',
    url: '/api/conversations?q=Cu%C3%A9ntame',
    headers: { cookie: cookies },
  });
  assert.equal(json(literal).conversations.length, 1);
});

test('la versión de Ollama se cachea entre peticiones', async () => {
  // Solo la sesión autenticada recibe la versión; la primera petición calienta la caché.
  await app.inject({ method: 'GET', url: '/api/status', headers: { cookie: cookies } });
  const before = calls.filter((call) => call.includes('/api/version')).length;

  const first = await app.inject({
    method: 'GET',
    url: '/api/status',
    headers: { cookie: cookies },
  });
  const second = await app.inject({
    method: 'GET',
    url: '/api/status',
    headers: { cookie: cookies },
  });
  assert.equal(first.statusCode, 200, first.body);
  assert.equal(second.statusCode, 200, second.body);
  assert.equal(json(first).authenticated, true);

  const after = calls.filter((call) => call.includes('/api/version')).length;
  assert.equal(after - before, 0, 'no se repite la consulta dentro del TTL');
});

test('sube una imagen, la sirve al dueño y la envía a Ollama como images', async () => {
  const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 1]);

  const fake = await app.inject({
    method: 'POST',
    url: '/api/attachments?name=falsa.png',
    headers: { ...headers, 'content-type': 'application/octet-stream' },
    payload: Buffer.from('esto no es una imagen'),
  });
  assert.equal(fake.statusCode, 400, fake.body);

  const uploaded = await app.inject({
    method: 'POST',
    url: '/api/attachments?name=foto.png',
    headers: { ...headers, 'content-type': 'application/octet-stream' },
    payload: png,
  });
  assert.equal(uploaded.statusCode, 201, uploaded.body);
  const attachment = json(uploaded).attachment;
  assert.equal(attachment.kind, 'png');
  assert.equal(attachment.url, `/api/attachments/${attachment.id}/content`);

  const content = await app.inject({
    method: 'GET',
    url: attachment.url,
    headers: { cookie: cookies },
  });
  assert.equal(content.statusCode, 200);
  assert.match(String(content.headers['content-type']), /image\/png/);
  assert.equal(content.rawPayload[0], 137);

  chatPayloads.length = 0;
  const res = await app.inject({
    method: 'POST',
    url: `/api/conversations/${conversationId}/messages`,
    headers,
    payload: { content: '¿Qué ves?', attachmentIds: [attachment.id] },
  });
  assert.equal(res.statusCode, 200, res.body);

  const payload = chatPayloads.find((item) =>
    item?.messages?.some((m: any) => Array.isArray(m.images)),
  );
  assert.ok(payload, 'la petición a Ollama debe llevar imágenes');
  const userMsg = payload.messages.find((m: any) => Array.isArray(m.images));
  assert.equal(userMsg.role, 'user');
  assert.equal(userMsg.images.length, 1);
  assert.equal(userMsg.images[0], png.toString('base64'));
  assert.match(userMsg.content, /Imagen adjunta/);
});

test('los enlaces públicos sirven las imágenes de la conversación', async () => {
  const share = await app.inject({
    method: 'POST',
    url: `/api/conversations/${conversationId}/share`,
    headers,
  });
  assert.equal(share.statusCode, 200, share.body);
  const token = json(share).token as string;

  const shared = await app.inject({ method: 'GET', url: `/api/shared/${token}` });
  assert.equal(shared.statusCode, 200, shared.body);
  const withImage = json(shared).messages.find(
    (message: any) => Array.isArray(message.attachments) && message.attachments.length > 0,
  );
  assert.ok(withImage, 'la conversación pública conserva los metadatos del adjunto');
  const url = withImage.attachments[0].url as string;
  assert.match(url, new RegExp(`^/api/shared/${token}/attachments/`));

  const image = await app.inject({ method: 'GET', url });
  assert.equal(image.statusCode, 200, image.body);
  assert.match(String(image.headers['content-type']), /image\/png/);
  assert.equal(image.rawPayload[0], 137);
});

test('no guarda el mensaje si la validación del modelo falla', async () => {
  const userId = json(setup).user.id as string;
  const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 1]);
  const uploaded = await app.inject({
    method: 'POST',
    url: '/api/attachments?name=sin-vision.png',
    headers: { ...headers, 'content-type': 'application/octet-stream' },
    payload: png,
  });
  assert.equal(uploaded.statusCode, 201, uploaded.body);
  const attachmentId = json(uploaded).attachment.id as string;

  const conversation = store.createConversation({ userId, model: 'gemma4:text-only' });
  const res = await app.inject({
    method: 'POST',
    url: `/api/conversations/${conversation.id}/messages`,
    headers,
    payload: { content: '¿Qué ves?', attachmentIds: [attachmentId] },
  });
  assert.equal(res.statusCode, 400, res.body);
  assert.equal(store.listMessages(conversation.id).length, 0, 'no se guarda el turno fallido');
  assert.equal(
    store.getAttachmentById(attachmentId)?.messageId,
    null,
    'el adjunto sigue pendiente para reintentarlo',
  );
});

test('regenerar no borra la respuesta anterior si la validación falla', async () => {
  const userId = json(setup).user.id as string;
  const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 1]);
  const conversation = store.createConversation({ userId, model: 'gemma4:text-only' });
  const question = store.addMessage({
    conversationId: conversation.id,
    role: 'user',
    content: 'Mira esta imagen',
  });
  const attachment = store.addAttachment({
    userId,
    filename: 'historica.png',
    kind: 'png',
    bytes: png.length,
    chars: 0,
    truncated: false,
    text: '',
    imageData: png,
  });
  store.attachToMessage({
    ids: [attachment.id],
    userId,
    conversationId: conversation.id,
    messageId: question.id,
  });
  const previous = store.addMessage({
    conversationId: conversation.id,
    role: 'assistant',
    content: 'Respuesta anterior que no debe perderse',
    model: 'gemma4:text-only',
  });

  const res = await app.inject({
    method: 'POST',
    url: `/api/conversations/${conversation.id}/messages`,
    headers,
    payload: { regenerate: true },
  });
  assert.equal(res.statusCode, 400, res.body);
  assert.ok(
    store.getMessageById(conversation.id, previous.id),
    'la respuesta anterior sigue guardada',
  );
});
