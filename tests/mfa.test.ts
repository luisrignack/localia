import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import assert from 'node:assert/strict';

const dataDir = mkdtempSync(join(tmpdir(), 'localia-mfa-'));
process.env.DATA_DIR = dataDir;
process.env.OLLAMA_URL = 'http://127.0.0.1:9';
process.env.LOG_LEVEL = 'silent';
process.env.NODE_ENV = 'test';
process.env.LOGIN_MAX_FAILS = '3';
process.env.SESSION_IDLE_HOURS = '8';

const { buildApp } = await import('../server/app.ts');
const { db } = await import('../server/db.ts');
const store = await import('../server/store.ts');
const { createSession, hashPassword } = await import('../server/auth.ts');
const { totpCode } = await import('../server/mfa.ts');

const app = await buildApp();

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

function wrongCode(secret: string): string {
  const code = totpCode(secret);
  return String((Number(code) + 1) % 1_000_000).padStart(6, '0');
}

// Alta inicial de administrador: por defecto el doble factor está desactivado
// y el administrador entra solo con contraseña.
const status = await app.inject({ method: 'GET', url: '/api/status' });
assert.deepEqual(json(status), { ok: true });
const baseCsrf = readCookie(status.headers['set-cookie'], 'localia_csrf');
assert.ok(baseCsrf);

const setup = await app.inject({
  method: 'POST',
  url: '/api/setup',
  headers: { cookie: `localia_csrf=${baseCsrf}`, 'x-csrf-token': baseCsrf! },
  payload: { username: 'admin', password: 'secreto-admin-mfa-123', displayName: 'Admin MFA' },
});
assert.equal(setup.statusCode, 200, setup.body);
assert.equal(json(setup).mfaRequired, undefined);
assert.equal(json(setup).user.role, 'admin');
assert.equal(json(setup).user.mfaEnabled, false);
const initialSession = readCookie(setup.headers['set-cookie'], 'localia_session');
const initialCsrf = readCookie(setup.headers['set-cookie'], 'localia_csrf') ?? baseCsrf;
assert.ok(initialSession, 'sin MFA obligatorio el alta ya inicia sesión');
const initialHeaders = {
  cookie: `localia_session=${initialSession}; localia_csrf=${initialCsrf}`,
  'x-csrf-token': initialCsrf,
};

const meSinMfa = await app.inject({
  method: 'GET',
  url: '/api/me',
  headers: { cookie: initialHeaders.cookie },
});
assert.equal(meSinMfa.statusCode, 200);
assert.equal(json(meSinMfa).user.mfaEnabled, false);

// El administrador activa el doble factor desde la configuración.
const defaultSetting = await app.inject({
  method: 'GET',
  url: '/api/admin/settings/admin-mfa',
  headers: { cookie: initialHeaders.cookie },
});
assert.equal(defaultSetting.statusCode, 200);
assert.equal(json(defaultSetting).required, false);

const enableMfa = await app.inject({
  method: 'PATCH',
  url: '/api/admin/settings/admin-mfa',
  headers: initialHeaders,
  payload: { required: true },
});
assert.equal(enableMfa.statusCode, 200, enableMfa.body);
assert.equal(json(enableMfa).required, true);
assert.equal(json(enableMfa).enrollmentRequired, true);

const staleSession = await app.inject({
  method: 'GET',
  url: '/api/me',
  headers: { cookie: initialHeaders.cookie },
});
assert.equal(staleSession.statusCode, 401, 'al activar MFA la sesión sin TOTP deja de valer');

// Con el doble factor activado, el login exige enrolar TOTP.
const loginForEnroll = await app.inject({
  method: 'POST',
  url: '/api/auth/login',
  headers: { cookie: `localia_csrf=${baseCsrf}`, 'x-csrf-token': baseCsrf! },
  payload: { username: 'admin', password: 'secreto-admin-mfa-123' },
});
assert.equal(loginForEnroll.statusCode, 200, loginForEnroll.body);
assert.equal(json(loginForEnroll).mfaRequired, true);
assert.equal(json(loginForEnroll).setupRequired, true);
assert.equal(readCookie(loginForEnroll.headers['set-cookie'], 'localia_session'), null);
const setupMfaToken = readCookie(loginForEnroll.headers['set-cookie'], 'localia_mfa');
assert.ok(setupMfaToken);

const setupMfaCookies = `localia_mfa=${setupMfaToken}; localia_csrf=${baseCsrf}`;
const setupMfa = await app.inject({
  method: 'POST',
  url: '/api/auth/mfa/setup',
  headers: { cookie: setupMfaCookies, 'x-csrf-token': baseCsrf! },
});
assert.equal(setupMfa.statusCode, 200, setupMfa.body);
const adminSecret = json(setupMfa).secret as string;
assert.match(json(setupMfa).otpauthUrl, /^otpauth:\/\/totp\//);

const setupVerified = await app.inject({
  method: 'POST',
  url: '/api/auth/mfa/verify',
  headers: { cookie: setupMfaCookies, 'x-csrf-token': baseCsrf! },
  payload: { code: totpCode(adminSecret) },
});
assert.equal(setupVerified.statusCode, 200, setupVerified.body);
assert.equal(json(setupVerified).user.mfaEnabled, true);
const adminId = json(setupVerified).user.id as string;
const adminSession = readCookie(setupVerified.headers['set-cookie'], 'localia_session');
const adminCsrf = readCookie(setupVerified.headers['set-cookie'], 'localia_csrf');
assert.ok(adminSession);
assert.ok(adminCsrf);
const adminCookies = `localia_session=${adminSession}; localia_csrf=${adminCsrf}`;
const adminHeaders = { cookie: adminCookies, 'x-csrf-token': adminCsrf! };

test('el login de administrador exige verificar el código TOTP antes de emitir sesión', async () => {
  const login = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    headers: { cookie: `localia_csrf=${adminCsrf}`, 'x-csrf-token': adminCsrf! },
    payload: { username: 'admin', password: 'secreto-admin-mfa-123' },
  });
  assert.equal(login.statusCode, 200, login.body);
  assert.equal(json(login).mfaRequired, true);
  assert.equal(json(login).setupRequired, false);
  assert.equal(
    readCookie(login.headers['set-cookie'], 'localia_session'),
    null,
    'sin MFA no hay sesión',
  );

  const mfaToken = readCookie(login.headers['set-cookie'], 'localia_mfa');
  assert.ok(mfaToken);
  const mfaCookies = `localia_mfa=${mfaToken}; localia_csrf=${adminCsrf}`;

  const bad = await app.inject({
    method: 'POST',
    url: '/api/auth/mfa/verify',
    headers: { cookie: mfaCookies, 'x-csrf-token': adminCsrf! },
    payload: { code: wrongCode(adminSecret) },
  });
  assert.equal(bad.statusCode, 401, bad.body);
  assert.equal(readCookie(bad.headers['set-cookie'], 'localia_session'), null);

  const good = await app.inject({
    method: 'POST',
    url: '/api/auth/mfa/verify',
    headers: { cookie: mfaCookies, 'x-csrf-token': adminCsrf! },
    payload: { code: totpCode(adminSecret) },
  });
  assert.equal(good.statusCode, 200, good.body);
  assert.ok(readCookie(good.headers['set-cookie'], 'localia_session'));
  assert.equal(json(good).user.username, 'admin');
});

test('la cuenta desactivada responde el mismo 401 genérico que credenciales incorrectas', async () => {
  const disabled = store.createUser({
    username: 'desactivada',
    displayName: 'Cuenta Desactivada',
    passwordHash: hashPassword('secreto-desactivada-123'),
    role: 'user',
  });
  store.setUserDisabled(disabled.id, true);

  const headers = { cookie: `localia_csrf=${adminCsrf}`, 'x-csrf-token': adminCsrf! };
  const wrong = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    headers,
    payload: { username: 'desactivada', password: 'clave-mala' },
  });
  assert.equal(wrong.statusCode, 401);
  const correct = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    headers,
    payload: { username: 'desactivada', password: 'secreto-desactivada-123' },
  });
  assert.equal(correct.statusCode, 401);
  assert.equal(json(correct).error, 'Usuario o contraseña incorrectos');
  assert.equal(
    json(wrong).error,
    json(correct).error,
    'mismo mensaje que una contraseña incorrecta',
  );

  const audit = await app.inject({
    method: 'GET',
    url: '/api/admin/audit?limit=50',
    headers: { cookie: adminCookies },
  });
  assert.equal(audit.statusCode, 200);
  const entries = json(audit).entries as Array<{
    event: string;
    targetUsername?: string;
    detail?: string;
  }>;
  assert.ok(
    entries.some(
      (entry) =>
        entry.event === 'login_fail' &&
        entry.targetUsername === 'desactivada' &&
        entry.detail === 'cuenta desactivada',
    ),
    'el motivo real queda solo en auditoría',
  );
});

test('la sesión caduca por límite absoluto aunque siga habiendo actividad', async () => {
  const user = store.createUser({
    username: 'sesion.larga',
    displayName: 'Sesión Larga',
    passwordHash: hashPassword('secreto-sesion-larga'),
    role: 'user',
  });
  const session = createSession(user.id, null, null);
  const created = new Date(Date.now() - 31 * 86_400_000).toISOString();
  const expires = new Date(Date.now() + 20 * 86_400_000).toISOString();
  db.prepare('UPDATE sessions SET created_at = ?, expires_at = ? WHERE user_id = ?').run(
    created,
    expires,
    user.id,
  );

  const expired = await app.inject({
    method: 'GET',
    url: '/api/me',
    headers: { cookie: `localia_session=${session.token}` },
  });
  assert.equal(expired.statusCode, 401, 'más de SESSION_ABSOLUTE_DAYS invalida la sesión');
  const row = db.prepare('SELECT id FROM sessions WHERE user_id = ?').get(user.id);
  assert.equal(row, undefined, 'la sesión vencida se elimina');

  // A los 25 días la renovación deslizante no puede superar el tope de 30.
  const stillValid = createSession(user.id, null, null);
  const createdAt = new Date(Date.now() - 25 * 86_400_000);
  db.prepare('UPDATE sessions SET created_at = ?, expires_at = ? WHERE user_id = ?').run(
    createdAt.toISOString(),
    new Date(Date.now() + 86_400_000).toISOString(),
    user.id,
  );
  const renewed = await app.inject({
    method: 'GET',
    url: '/api/me',
    headers: { cookie: `localia_session=${stillValid.token}; localia_csrf=csrf-absoluto` },
  });
  assert.equal(renewed.statusCode, 200, renewed.body);
  const updated = db.prepare('SELECT expires_at FROM sessions WHERE user_id = ?').get(user.id) as {
    expires_at: string;
  };
  const maxAllowed = createdAt.getTime() + 30 * 86_400_000;
  assert.ok(
    new Date(updated.expires_at).getTime() <= maxAllowed,
    'la renovación deslizante queda acotada por el límite absoluto',
  );
});

test('promover a administrador invalida sesiones y exige enrolar MFA al entrar', async () => {
  const created = await app.inject({
    method: 'POST',
    url: '/api/admin/users',
    headers: adminHeaders,
    payload: { username: 'promovida', password: 'secreto-promovida-123', displayName: 'Promovida' },
  });
  assert.equal(created.statusCode, 201, created.body);
  const id = json(created).user.id as string;

  const login = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    headers: { cookie: `localia_csrf=${adminCsrf}`, 'x-csrf-token': adminCsrf! },
    payload: { username: 'promovida', password: 'secreto-promovida-123' },
  });
  assert.equal(login.statusCode, 200, login.body);
  const session = readCookie(login.headers['set-cookie'], 'localia_session');
  assert.ok(session);
  const meBefore = await app.inject({
    method: 'GET',
    url: '/api/me',
    headers: { cookie: `localia_session=${session}` },
  });
  assert.equal(meBefore.statusCode, 200);

  const promoted = await app.inject({
    method: 'PATCH',
    url: `/api/admin/users/${id}/role`,
    headers: adminHeaders,
    payload: { role: 'admin' },
  });
  assert.equal(promoted.statusCode, 200, promoted.body);
  assert.equal(json(promoted).user.mfaEnabled, false);

  const meAfter = await app.inject({
    method: 'GET',
    url: '/api/me',
    headers: { cookie: `localia_session=${session}` },
  });
  assert.equal(meAfter.statusCode, 401, 'la sesión anterior deja de valer al ascender');

  const relogin = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    headers: { cookie: `localia_csrf=${adminCsrf}`, 'x-csrf-token': adminCsrf! },
    payload: { username: 'promovida', password: 'secreto-promovida-123' },
  });
  assert.equal(relogin.statusCode, 200, relogin.body);
  assert.equal(json(relogin).mfaRequired, true);
  assert.equal(json(relogin).setupRequired, true, 'un admin nuevo debe enrolar TOTP');
});

test('otro administrador puede restablecer el MFA y se cierran sus sesiones', async () => {
  const created = await app.inject({
    method: 'POST',
    url: '/api/admin/users',
    headers: adminHeaders,
    payload: {
      username: 'admin.dos',
      password: 'secreto-admin-dos-123',
      displayName: 'Admin Dos',
      role: 'admin',
    },
  });
  assert.equal(created.statusCode, 201, created.body);
  const id = json(created).user.id as string;

  const login = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    headers: { cookie: `localia_csrf=${adminCsrf}`, 'x-csrf-token': adminCsrf! },
    payload: { username: 'admin.dos', password: 'secreto-admin-dos-123' },
  });
  assert.equal(login.statusCode, 200, login.body);
  const mfaToken = readCookie(login.headers['set-cookie'], 'localia_mfa');
  assert.ok(mfaToken);
  const mfaCookies = `localia_mfa=${mfaToken}; localia_csrf=${adminCsrf}`;
  const mfaSetup = await app.inject({
    method: 'POST',
    url: '/api/auth/mfa/setup',
    headers: { cookie: mfaCookies, 'x-csrf-token': adminCsrf! },
  });
  assert.equal(mfaSetup.statusCode, 200, mfaSetup.body);
  const verified = await app.inject({
    method: 'POST',
    url: '/api/auth/mfa/verify',
    headers: { cookie: mfaCookies, 'x-csrf-token': adminCsrf! },
    payload: { code: totpCode(json(mfaSetup).secret) },
  });
  assert.equal(verified.statusCode, 200, verified.body);
  const secondSession = readCookie(verified.headers['set-cookie'], 'localia_session');
  assert.ok(secondSession);

  const reset = await app.inject({
    method: 'DELETE',
    url: `/api/admin/users/${id}/mfa`,
    headers: adminHeaders,
  });
  assert.equal(reset.statusCode, 200, reset.body);
  assert.equal(json(reset).user.mfaEnabled, false);

  const stale = await app.inject({
    method: 'GET',
    url: '/api/me',
    headers: { cookie: `localia_session=${secondSession}` },
  });
  assert.equal(stale.statusCode, 401);

  const selfReset = await app.inject({
    method: 'DELETE',
    url: `/api/admin/users/${adminId}/mfa`,
    headers: adminHeaders,
  });
  assert.equal(selfReset.statusCode, 400);
});

test('solo un administrador puede cambiar la opción de doble factor', async () => {
  const created = await app.inject({
    method: 'POST',
    url: '/api/admin/users',
    headers: adminHeaders,
    payload: { username: 'comun.mfa', password: 'secreto-comun-123' },
  });
  assert.equal(created.statusCode, 201, created.body);
  const login = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    headers: { cookie: `localia_csrf=${adminCsrf}`, 'x-csrf-token': adminCsrf! },
    payload: { username: 'comun.mfa', password: 'secreto-comun-123' },
  });
  const session = readCookie(login.headers['set-cookie'], 'localia_session');
  const csrf = readCookie(login.headers['set-cookie'], 'localia_csrf') ?? baseCsrf;
  const res = await app.inject({
    method: 'PATCH',
    url: '/api/admin/settings/admin-mfa',
    headers: { cookie: `localia_session=${session}; localia_csrf=${csrf}`, 'x-csrf-token': csrf },
    payload: { required: false },
  });
  assert.equal(res.statusCode, 403, res.body);
});

test('desactivar el doble factor permite a los administradores entrar sin TOTP', async () => {
  const disable = await app.inject({
    method: 'PATCH',
    url: '/api/admin/settings/admin-mfa',
    headers: adminHeaders,
    payload: { required: false },
  });
  assert.equal(disable.statusCode, 200, disable.body);
  assert.equal(json(disable).required, false);
  assert.equal(json(disable).enrollmentRequired, false);

  const login = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    headers: { cookie: `localia_csrf=${adminCsrf}`, 'x-csrf-token': adminCsrf! },
    payload: { username: 'admin', password: 'secreto-admin-mfa-123' },
  });
  assert.equal(login.statusCode, 200, login.body);
  assert.equal(json(login).mfaRequired, undefined);
  assert.equal(json(login).user.role, 'admin');
  const session = readCookie(login.headers['set-cookie'], 'localia_session');
  const csrf = readCookie(login.headers['set-cookie'], 'localia_csrf') ?? adminCsrf;
  assert.ok(session);

  // El administrador conserva acceso al panel aunque ya no se le pida TOTP.
  const users = await app.inject({
    method: 'GET',
    url: '/api/admin/users',
    headers: { cookie: `localia_session=${session}; localia_csrf=${csrf}` },
  });
  assert.equal(users.statusCode, 200, users.body);

  // Volver a activarlo no exige re-enrolar si la cuenta ya tiene TOTP.
  const enable = await app.inject({
    method: 'PATCH',
    url: '/api/admin/settings/admin-mfa',
    headers: { cookie: `localia_session=${session}; localia_csrf=${csrf}`, 'x-csrf-token': csrf },
    payload: { required: true },
  });
  assert.equal(enable.statusCode, 200, enable.body);
  assert.equal(json(enable).enrollmentRequired, false);

  const relogin = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    headers: { cookie: `localia_csrf=${csrf}`, 'x-csrf-token': csrf },
    payload: { username: 'admin', password: 'secreto-admin-mfa-123' },
  });
  assert.equal(relogin.statusCode, 200, relogin.body);
  assert.equal(json(relogin).mfaRequired, true);
  assert.equal(json(relogin).setupRequired, false);
});
