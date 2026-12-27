import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import assert from 'node:assert/strict';

const dataDir = mkdtempSync(join(tmpdir(), 'localia-login-lock-'));
process.env.DATA_DIR = dataDir;
process.env.OLLAMA_URL = 'http://127.0.0.1:9';
process.env.LOG_LEVEL = 'silent';
process.env.NODE_ENV = 'test';
process.env.LOGIN_MAX_FAILS = '3';
process.env.LOGIN_LOCK_MINUTES = '15';

const { buildApp } = await import('../server/app.ts');
const { db } = await import('../server/db.ts');
const store = await import('../server/store.ts');
const { hashPassword } = await import('../server/auth.ts');

const app = await buildApp();
store.setAdminMfaRequired(false);

after(async () => {
  await app.close();
  db.close();
  rmSync(dataDir, { recursive: true, force: true });
});

const headers = { cookie: 'localia_csrf=test-bloqueo-ip', 'x-csrf-token': 'test-bloqueo-ip' };

test('el bloqueo por fallos es por usuario e IP y no deja bloquear la cuenta desde otra IP', async () => {
  store.createUser({
    username: 'aislada',
    displayName: 'Aislada',
    passwordHash: hashPassword('secreto-aislada-123'),
    role: 'user',
  });

  const login = (password: string, remoteAddress: string) =>
    app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers,
      remoteAddress,
      payload: { username: 'aislada', password },
    });

  for (let i = 0; i < 3; i += 1) {
    const fail = await login('clave-mala', '10.0.0.1');
    assert.equal(fail.statusCode, 401, `fallo ${i + 1}`);
  }

  const blocked = await login('secreto-aislada-123', '10.0.0.1');
  assert.equal(blocked.statusCode, 429, 'la misma IP queda bloqueada');
  assert.ok(store.loginLockRemainingMs('aislada', '10.0.0.1') > 0);
  assert.equal(
    store.loginLockRemainingMs('aislada', '10.0.0.2'),
    0,
    'otra IP no hereda el bloqueo',
  );

  const legitimate = await login('secreto-aislada-123', '10.0.0.2');
  assert.equal(legitimate.statusCode, 200, legitimate.body);
  assert.equal(
    store.getLoginAttempt('aislada', '10.0.0.1')?.fails,
    3,
    'el atacante sigue bloqueado en su propia IP',
  );

  assert.equal(store.unlockLogin('aislada'), true);
  assert.equal(store.loginLockRemainingMs('aislada', '10.0.0.1'), 0);
  assert.equal(store.loginLockRemainingMs('aislada', '10.0.0.2'), 0);
});

test('tras expirar el bloqueo los fallos vuelven a contarse desde uno', () => {
  for (let i = 0; i < 3; i += 1) {
    store.recordLoginFailure('temporal', 3, 15, '10.0.0.3');
  }
  const past = new Date(Date.now() - 60_000).toISOString();
  db.prepare(
    "UPDATE login_attempts SET locked_until = ? WHERE username = 'temporal' AND ip = '10.0.0.3'",
  ).run(past);

  const next = store.recordLoginFailure('temporal', 3, 15, '10.0.0.3');
  assert.equal(next.fails, 1);
  assert.equal(next.lockedUntil, null);
});
