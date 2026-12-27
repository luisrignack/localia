import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import assert from 'node:assert/strict';

const dataDir = mkdtempSync(join(tmpdir(), 'localia-attachments-race-'));
process.env.DATA_DIR = dataDir;
process.env.OLLAMA_URL = 'http://127.0.0.1:9';
process.env.LOG_LEVEL = 'silent';
process.env.NODE_ENV = 'test';
process.env.MAX_USER_STORAGE_MB = '1';
process.env.ATTACHMENT_RATE_LIMIT = '20';

const { buildApp } = await import('../server/app.ts');
const { db } = await import('../server/db.ts');
const store = await import('../server/store.ts');

const app = await buildApp();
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

test('dos subidas simultáneas no pueden superar juntas la cuota de almacenamiento', async () => {
  const status = await app.inject({ method: 'GET', url: '/api/status' });
  const csrf0 = readCookie(status.headers['set-cookie'], 'localia_csrf');
  assert.ok(csrf0);
  const setup = await app.inject({
    method: 'POST',
    url: '/api/setup',
    headers: { cookie: `localia_csrf=${csrf0}`, 'x-csrf-token': csrf0 },
    payload: { username: 'cuota', password: 'secreto-cuota-123' },
  });
  assert.equal(setup.statusCode, 200, setup.body);
  const session = readCookie(setup.headers['set-cookie'], 'localia_session');
  const csrf = readCookie(setup.headers['set-cookie'], 'localia_csrf') ?? csrf0;
  assert.ok(session);
  const headers = {
    cookie: `localia_session=${session}; localia_csrf=${csrf}`,
    'x-csrf-token': csrf,
    'content-type': 'application/octet-stream',
  };

  // Cada archivo cabe por separado (700 KB < 1 MB), pero juntos superan la cuota.
  const payload = Buffer.alloc(700 * 1024, 0x61);
  const upload = (name: string) =>
    app.inject({ method: 'POST', url: `/api/attachments?name=${name}`, headers, payload });

  const [first, second] = await Promise.all([upload('primero.txt'), upload('segundo.txt')]);
  const codes = [first.statusCode, second.statusCode].sort((a, b) => a - b);
  assert.deepEqual(codes, [201, 413], `${first.body}\n${second.body}`);

  const owner = store.listUsers().find((user) => user.username === 'cuota');
  assert.ok(owner);
  const used = store.getUserStorageBytes(owner.id);
  assert.ok(used <= 1024 * 1024, `cuota superada: ${used}`);
  assert.equal(used, 700 * 1024);
});
