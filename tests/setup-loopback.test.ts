import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import assert from 'node:assert/strict';

const dataDir = mkdtempSync(join(tmpdir(), 'localia-setup-loopback-'));
process.env.DATA_DIR = dataDir;
process.env.OLLAMA_URL = 'http://127.0.0.1:9';
process.env.LOG_LEVEL = 'silent';
process.env.NODE_ENV = 'test';
delete process.env.SETUP_TOKEN;

const { buildApp } = await import('../server/app.ts');
const { db } = await import('../server/db.ts');
const store = await import('../server/store.ts');

const app = await buildApp();
// Esta prueba verifica el alta desde localhost, no el flujo MFA.
store.setAdminMfaRequired(false);

after(async () => {
  await app.close();
  db.close();
  rmSync(dataDir, { recursive: true, force: true });
});

function cookie(header: string | string[] | undefined, name: string): string | null {
  const list = Array.isArray(header) ? header : header ? [header] : [];
  for (const item of list) {
    const match = new RegExp(`(?:^|;\\s*)${name}=([^;]+)`).exec(item);
    if (match) return decodeURIComponent(match[1]);
  }
  return null;
}

test('sin SETUP_TOKEN el alta inicial solo se acepta desde localhost', async () => {
  const status = await app.inject({
    method: 'GET',
    url: '/api/status',
    remoteAddress: '10.0.0.5',
  });
  const csrf = cookie(status.headers['set-cookie'], 'localia_csrf');
  assert.ok(csrf);

  const remote = await app.inject({
    method: 'POST',
    url: '/api/setup',
    remoteAddress: '10.0.0.5',
    headers: { cookie: `localia_csrf=${csrf}`, 'x-csrf-token': csrf! },
    payload: { username: 'admin.remoto', password: 'secreto-admin-123' },
  });
  assert.equal(remote.statusCode, 403, remote.body);

  const local = await app.inject({
    method: 'POST',
    url: '/api/setup',
    remoteAddress: '127.0.0.1',
    headers: { cookie: `localia_csrf=${csrf}`, 'x-csrf-token': csrf! },
    payload: { username: 'admin.local', password: 'secreto-admin-123' },
  });
  assert.equal(local.statusCode, 200, local.body);
  assert.ok(cookie(local.headers['set-cookie'], 'localia_session'));
});
