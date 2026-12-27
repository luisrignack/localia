import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import assert from 'node:assert/strict';

const dataDir = mkdtempSync(join(tmpdir(), 'localia-limits-'));
process.env.DATA_DIR = dataDir;
process.env.OLLAMA_URL = 'http://127.0.0.1:9';
process.env.LOG_LEVEL = 'silent';
process.env.NODE_ENV = 'test';
process.env.MAX_USER_STORAGE_MB = '1';
process.env.ATTACHMENT_RATE_LIMIT = '5';

const { buildApp } = await import('../server/app.ts');
const { db } = await import('../server/db.ts');
const { buildDocx } = await import('../server/documents/docx.ts');

const app = await buildApp();
// Flujo MFA cubierto en mfa.test.ts.
(await import('../server/store.ts')).setAdminMfaRequired(false);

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

test('cuota por usuario, rate limit de adjuntos y extracción en worker', async () => {
  const status = await app.inject({ method: 'GET', url: '/api/status' });
  const csrf0 = readCookie(status.headers['set-cookie'], 'localia_csrf');
  const setup = await app.inject({
    method: 'POST',
    url: '/api/setup',
    headers: { cookie: `localia_csrf=${csrf0}`, 'x-csrf-token': csrf0! },
    payload: { username: 'admin', password: 'secreto-admin-123', displayName: 'Admin' },
  });
  assert.equal(setup.statusCode, 200, setup.body);

  const session = readCookie(setup.headers['set-cookie'], 'localia_session');
  const csrf = readCookie(setup.headers['set-cookie'], 'localia_csrf') ?? csrf0;
  const headers = {
    cookie: `localia_session=${session}; localia_csrf=${csrf}`,
    'x-csrf-token': csrf!,
    'content-type': 'application/octet-stream',
  };

  const upload = (name: string, payload: Buffer) =>
    app.inject({ method: 'POST', url: `/api/attachments?name=${name}`, headers, payload });

  const halfMb = Buffer.alloc(600 * 1024, 0x61); // texto 'a' repetido
  const first = await upload('grande-1.txt', halfMb);
  assert.equal(first.statusCode, 201, first.body);
  const firstId = json(first).attachment.id as string;

  // Segundo archivo de 600 KB: supera la cuota de 1 MB.
  const second = await upload('grande-2.txt', halfMb);
  assert.equal(second.statusCode, 413, second.body);
  assert.match(second.body, /cuota de almacenamiento/i);

  const tiny = await upload('nota.txt', Buffer.from('Hola, mundo.'));
  assert.equal(tiny.statusCode, 201, tiny.body);

  // DOCX real extraído en el worker (con límite de memoria y tiempo).
  const docx = await buildDocx({ markdown: '# Título\n\nContenido de prueba.' });
  const docUpload = await upload('prueba.docx', docx);
  assert.equal(docUpload.statusCode, 201, docUpload.body);
  assert.equal(json(docUpload).attachment.kind, 'docx');

  // Borrar libera cuota.
  const removed = await app.inject({
    method: 'DELETE',
    url: `/api/attachments/${firstId}`,
    headers: { cookie: headers.cookie, 'x-csrf-token': csrf! },
  });
  assert.equal(removed.statusCode, 204);

  const third = await upload('grande-3.txt', halfMb);
  assert.equal(third.statusCode, 201, third.body);

  // Tras 5 subidas en el mismo minuto, la sexta se rechaza por rate limit.
  const limited = await upload('otra.txt', Buffer.from('otra'));
  assert.equal(limited.statusCode, 429, limited.body);
  assert.match(limited.body, /Demasiadas subidas/i);
});
