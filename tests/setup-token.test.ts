import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import assert from 'node:assert/strict';

const dataDir = mkdtempSync(join(tmpdir(), 'localia-setup-token-'));
process.env.DATA_DIR = dataDir;
process.env.OLLAMA_URL = 'http://127.0.0.1:9';
process.env.LOG_LEVEL = 'silent';
process.env.NODE_ENV = 'test';
process.env.SETUP_TOKEN = 'token-de-instalacion-de-prueba';

const { buildApp } = await import('../server/app.ts');
const { db } = await import('../server/db.ts');
const store = await import('../server/store.ts');

const app = await buildApp();
// Esta prueba verifica el alta con token, no el flujo MFA.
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

test('con SETUP_TOKEN el alta inicial exige el token correcto', async () => {
  const status = await app.inject({
    method: 'GET',
    url: '/api/status',
    remoteAddress: '10.0.0.5',
  });
  const csrf = cookie(status.headers['set-cookie'], 'localia_csrf');
  assert.ok(csrf);

  const payload = { username: 'admin.token', password: 'secreto-admin-123' };

  const missing = await app.inject({
    method: 'POST',
    url: '/api/setup',
    remoteAddress: '10.0.0.5',
    headers: { cookie: `localia_csrf=${csrf}`, 'x-csrf-token': csrf! },
    payload,
  });
  assert.equal(missing.statusCode, 401, missing.body);

  const wrong = await app.inject({
    method: 'POST',
    url: '/api/setup',
    remoteAddress: '10.0.0.5',
    headers: {
      cookie: `localia_csrf=${csrf}`,
      'x-csrf-token': csrf!,
      'x-setup-token': 'otro-token',
    },
    payload,
  });
  assert.equal(wrong.statusCode, 401, wrong.body);

  const ok = await app.inject({
    method: 'POST',
    url: '/api/setup',
    remoteAddress: '10.0.0.5',
    headers: {
      cookie: `localia_csrf=${csrf}`,
      'x-csrf-token': csrf!,
      'x-setup-token': 'token-de-instalacion-de-prueba',
    },
    payload,
  });
  assert.equal(ok.statusCode, 200, ok.body);
  assert.equal(JSON.parse(ok.body).user.role, 'admin');
  assert.ok(cookie(ok.headers['set-cookie'], 'localia_session'));

  // Una vez creado el administrador, el alta queda cerrada aunque el token
  // siga siendo válido.
  const again = await app.inject({
    method: 'POST',
    url: '/api/setup',
    remoteAddress: '10.0.0.5',
    headers: {
      cookie: `localia_csrf=${csrf}`,
      'x-csrf-token': csrf!,
      'x-setup-token': 'token-de-instalacion-de-prueba',
    },
    payload: { username: 'admin.dos', password: 'secreto-admin-123' },
  });
  assert.equal(again.statusCode, 409, again.body);
});
