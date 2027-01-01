import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import assert from 'node:assert/strict';

const dataDir = mkdtempSync(join(tmpdir(), 'localia-trust-proxy-'));
process.env.DATA_DIR = dataDir;
process.env.OLLAMA_URL = 'http://127.0.0.1:9';
process.env.LOG_LEVEL = 'silent';
process.env.NODE_ENV = 'test';
process.env.TRUST_PROXY = '2';

const { buildApp, isTrustedProxyAddress, trustProxyHop } = await import('../server/app.ts');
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

test('solo se confían rangos privados, loopback, enlace local y únicos locales', () => {
  for (const address of [
    '172.17.0.2',
    '10.0.0.5',
    '192.168.1.10',
    '127.0.0.1',
    '::1',
    '::ffff:10.0.0.1',
    'fc00::1',
    'fe80::1',
  ]) {
    assert.equal(isTrustedProxyAddress(address), true, address);
  }

  for (const address of ['8.8.8.8', '203.0.113.5', '100.64.0.1', '2001:db8::1', 'no-es-ip']) {
    assert.equal(isTrustedProxyAddress(address), false, address);
  }
});

test('trustProxyHop respeta el número de saltos configurado', () => {
  assert.equal(trustProxyHop('172.17.0.2', 0), true);
  assert.equal(trustProxyHop('172.17.0.2', 1), true);
  assert.equal(trustProxyHop('172.17.0.2', 2), false);
  assert.equal(trustProxyHop('8.8.8.8', 0), false);
});

test('el alta inicial no se puede saltar falseando X-Forwarded-For', async () => {
  const status = await app.inject({ method: 'GET', url: '/api/status' });
  const csrf = readCookie(status.headers['set-cookie'], 'localia_csrf');
  assert.ok(csrf);
  const headers = { cookie: `localia_csrf=${csrf}`, 'x-csrf-token': csrf };
  const payload = { username: 'admin.proxy', password: 'secreto-proxy-123' };

  const publicClient = await app.inject({
    method: 'POST',
    url: '/api/setup',
    headers: { ...headers, 'x-forwarded-for': '8.8.8.8' },
    payload,
    remoteAddress: '172.17.0.2',
  });
  assert.equal(publicClient.statusCode, 403, publicClient.body);

  const directPublic = await app.inject({
    method: 'POST',
    url: '/api/setup',
    headers: { ...headers, 'x-forwarded-for': '127.0.0.1' },
    payload,
    remoteAddress: '8.8.8.8',
  });
  assert.equal(directPublic.statusCode, 403, directPublic.body);

  const spoofedChain = await app.inject({
    method: 'POST',
    url: '/api/setup',
    headers: { ...headers, 'x-forwarded-for': '127.0.0.1, 8.8.8.8' },
    payload,
    remoteAddress: '172.17.0.2',
  });
  assert.equal(spoofedChain.statusCode, 403, spoofedChain.body);

  const loopbackThroughProxy = await app.inject({
    method: 'POST',
    url: '/api/setup',
    headers: { ...headers, 'x-forwarded-for': '127.0.0.1' },
    payload,
    remoteAddress: '172.17.0.2',
  });
  assert.equal(loopbackThroughProxy.statusCode, 200, loopbackThroughProxy.body);
});
