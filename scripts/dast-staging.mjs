#!/usr/bin/env node
/**
 * Comprobaciones DAST básicas y no destructivas contra una instancia de
 * STAGING. No sustituye a OWASP ZAP ni a un pentest, pero detecta regresiones
 * de exposición de /api/status y /api/health, cabeceras, CSRF y autenticación.
 *
 * Uso:
 *   STAGING_URL=https://staging.local CONFIRM_STAGING=1 node scripts/dast-staging.mjs
 *   node scripts/dast-staging.mjs --url https://staging.local --confirm-staging [--insecure]
 */
function arg(name, fallback) {
  const index = process.argv.indexOf(`--${name}`);
  if (index >= 0 && process.argv[index + 1]) return process.argv[index + 1];
  return process.env[name.toUpperCase().replaceAll('-', '_')] ?? fallback;
}
function flag(name) {
  return (
    process.argv.includes(`--${name}`) ||
    ['1', 'true', 'yes'].includes(
      String(process.env[name.toUpperCase().replaceAll('-', '_')] ?? '').toLowerCase(),
    )
  );
}

const target = String(arg('url', '')).replace(/\/+$/, '');
const confirmed = flag('confirm-staging');
const insecure = flag('insecure');

if (insecure) {
  process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
  console.warn('AVISO: validación TLS desactivada. Úsalo solo con certificados de staging.');
}
if (!target || !/^https?:\/\//i.test(target)) {
  console.error('Indica la URL de staging con --url o STAGING_URL (http/https).');
  process.exit(2);
}
if (!confirmed) {
  console.error(
    'Esta prueba solo debe ejecutarse contra STAGING, nunca producción. Repite con --confirm-staging o CONFIRM_STAGING=1.',
  );
  process.exit(2);
}

const results = [];
function check(name, condition, detail = '') {
  results.push({ name, ok: Boolean(condition), detail });
  console.log(
    `${condition ? 'OK  ' : 'FALLO'} ${name}${detail && !condition ? ` — ${detail}` : ''}`,
  );
}
async function get(path, options = {}) {
  return fetch(`${target}${path}`, {
    method: options.method ?? 'GET',
    headers: options.headers ?? { accept: 'application/json' },
    body: options.body,
    redirect: 'manual',
    signal: AbortSignal.timeout(20_000),
  });
}
function readCookie(headers, name) {
  const list = typeof headers.getSetCookie === 'function' ? headers.getSetCookie() : [];
  for (const raw of list) {
    const match = new RegExp(`(?:^|;\\s*)${name}=([^;]+)`).exec(raw);
    if (match) return decodeURIComponent(match[1]);
  }
  return null;
}

try {
  // 1. Endpoints públicos mínimos: no deben filtrar versión ni estado de Ollama.
  const health = await get('/api/health');
  const healthText = await health.text();
  let healthJson = null;
  try {
    healthJson = JSON.parse(healthText);
  } catch {
    /* se reporta abajo */
  }
  check('/api/health responde 200', health.status === 200, `HTTP ${health.status}`);
  check(
    '/api/health devuelve solo {ok:true}',
    healthJson && Object.keys(healthJson).length === 1 && healthJson.ok === true,
    healthText.slice(0, 200),
  );

  const status = await get('/api/status');
  const statusText = await status.text();
  let statusJson = null;
  try {
    statusJson = JSON.parse(statusText);
  } catch {
    /* se reporta abajo */
  }
  check('/api/status sin sesión responde 200', status.status === 200, `HTTP ${status.status}`);
  check(
    '/api/status sin sesión devuelve solo {ok:true}',
    statusJson && Object.keys(statusJson).length === 1 && statusJson.ok === true,
    statusText.slice(0, 200),
  );
  const csrf = readCookie(status.headers, 'localia_csrf');
  check('/api/status emite cookie CSRF', Boolean(csrf));

  // 2. Cabeceras de endurecimiento presentes.
  const headers = status.headers;
  check(
    'X-Content-Type-Options nosniff',
    (headers.get('x-content-type-options') ?? '').toLowerCase() === 'nosniff',
  );
  check(
    'Content-Security-Policy presente y restrictiva',
    (headers.get('content-security-policy') ?? '').includes("default-src 'self'"),
  );
  check('Referrer-Policy presente', Boolean(headers.get('referrer-policy')));

  // 3. Rutas autenticadas y CSRF.
  const me = await get('/api/me');
  check('/api/me sin sesión responde 401', me.status === 401, `HTTP ${me.status}`);
  const admin = await get('/api/admin/users');
  check('/api/admin/users sin sesión responde 401', admin.status === 401, `HTTP ${admin.status}`);

  const noCsrf = await get('/api/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ username: 'inexistente', password: 'x' }),
  });
  check(
    'POST /api/auth/login sin CSRF responde 403',
    noCsrf.status === 403,
    `HTTP ${noCsrf.status}`,
  );

  // 4. Credenciales inválidas: mensaje genérico (no revela existencia).
  const badLogin = await get('/api/auth/login', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json',
      cookie: `localia_csrf=${csrf ?? ''}`,
      'x-csrf-token': csrf ?? '',
    },
    body: JSON.stringify({ username: `noexiste-${Date.now()}`, password: 'clave-incorrecta-123' }),
  });
  const badText = await badLogin.text();
  let badJson = null;
  try {
    badJson = JSON.parse(badText);
  } catch {
    /* se reporta abajo */
  }
  check('Login inválido responde 401', badLogin.status === 401, `HTTP ${badLogin.status}`);
  check(
    'Login inválido devuelve mensaje genérico',
    badJson?.error === 'Usuario o contraseña incorrectos',
    badText.slice(0, 200),
  );

  // 5. Enlace público inexistente no filtra información.
  const shared = await get('/api/shared/token-inexistente-dast');
  check('/api/shared inexistente responde 404', shared.status === 404, `HTTP ${shared.status}`);

  const failed = results.filter((item) => !item.ok);
  console.log(`\n${results.length - failed.length}/${results.length} comprobaciones correctas.`);
  if (failed.length) process.exit(1);
} catch (err) {
  console.error(
    `Error de red durante las comprobaciones: ${err instanceof Error ? err.message : String(err)}`,
  );
  process.exit(1);
}
