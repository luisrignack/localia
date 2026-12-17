#!/usr/bin/env node
/**
 * Prueba de carga controlada de /api/attachments contra una instancia de
 * STAGING (nunca producción). Usa una cuenta común (los administradores
 * exigen MFA y no están pensados para este script).
 *
 * Ejemplo:
 *   TARGET_URL=https://staging.local LOAD_USER=carga LOAD_PASSWORD=... \
 *     node scripts/load-attachments.mjs --requests 80 --concurrency 4 --size-kb 128
 */
import { randomBytes } from 'node:crypto';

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

const target = String(arg('url', 'http://127.0.0.1:3000')).replace(/\/+$/, '');
const username = String(arg('user', ''));
const password = String(arg('password', ''));
const total = Math.max(1, Number.parseInt(arg('requests', '60'), 10) || 60);
const concurrency = Math.max(1, Math.min(32, Number.parseInt(arg('concurrency', '4'), 10) || 4));
const sizeKb = Math.max(1, Math.min(2048, Number.parseInt(arg('size-kb', '128'), 10) || 128));
const keep = flag('keep');
const insecure = flag('insecure');
const allowRateLimit = flag('allow-rate-limit');
const maxP95Ms = Math.max(1, Number.parseInt(arg('max-p95-ms', '5000'), 10) || 5000);

if (insecure) {
  process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
  console.warn('AVISO: validación TLS desactivada para esta prueba de staging.');
}
if (!username || !password) {
  console.error('Faltan credenciales: define LOAD_USER y LOAD_PASSWORD (o usa --user/--password).');
  process.exit(2);
}
if (!/^https?:\/\//i.test(target)) {
  console.error('TARGET_URL debe empezar por http:// o https://');
  process.exit(2);
}

const jar = new Map();
function saveCookies(res) {
  const list = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
  for (const raw of list) {
    const pair = raw.split(';', 1)[0];
    const eq = pair.indexOf('=');
    if (eq <= 0) continue;
    const name = pair.slice(0, eq).trim();
    const value = pair.slice(eq + 1).trim();
    if (!value) jar.delete(name);
    else jar.set(name, value);
  }
}
function cookieHeader() {
  return [...jar.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
}
async function request(path, options = {}) {
  const method = options.method ?? 'GET';
  const headers = { accept: 'application/json', ...(options.headers ?? {}) };
  const cookie = cookieHeader();
  if (cookie) headers.cookie = cookie;
  if (method !== 'GET' && method !== 'HEAD') {
    const token = jar.get('localia_csrf');
    if (token) headers['x-csrf-token'] = token;
  }
  const res = await fetch(`${target}${path}`, {
    method,
    headers,
    body: options.body,
    redirect: 'manual',
    signal: AbortSignal.timeout(30_000),
  });
  saveCookies(res);
  return res;
}

async function login() {
  const status = await request('/api/status');
  if (!status.ok) throw new Error(`/api/status respondió ${status.status}`);
  if (!jar.has('localia_csrf'))
    throw new Error('La respuesta de /api/status no emitió la cookie CSRF');
  const res = await request('/api/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(`Login fallido para ${username}: ${res.status} ${data.error ?? ''}`.trim());
  }
  if (data.mfaRequired) {
    throw new Error(
      'La cuenta usada exige MFA (es administradora). Crea un usuario común para la prueba de carga.',
    );
  }
  if (!jar.has('localia_session')) throw new Error('El login no emitió la cookie de sesión');
  return data.user;
}

function payloadFor(index) {
  const size = sizeKb * 1024;
  const seed = `carga-${index}-${randomBytes(6).toString('hex')}\n`;
  const repeated = seed.repeat(Math.ceil(size / Buffer.byteLength(seed)));
  return Buffer.from(repeated).subarray(0, size);
}

function percentile(sorted, p) {
  if (!sorted.length) return 0;
  const index = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, index)];
}

const statuses = {};
const uploadLatencies = [];
const deleteLatencies = [];
let uploadedBytes = 0;
let networkErrors = 0;
const errorSamples = [];

function record(status, latency, bucket = 'upload') {
  statuses[`${bucket}:${status}`] = (statuses[`${bucket}:${status}`] ?? 0) + 1;
  if (bucket === 'upload') uploadLatencies.push(latency);
  else deleteLatencies.push(latency);
}

async function worker(nextIndex) {
  while (true) {
    const index = nextIndex();
    if (index >= total) return;
    const payload = payloadFor(index);
    const started = performance.now();
    let res;
    try {
      res = await request(`/api/attachments?name=carga-${index}.txt`, {
        method: 'POST',
        headers: { 'content-type': 'application/octet-stream' },
        body: payload,
      });
    } catch (err) {
      networkErrors += 1;
      if (errorSamples.length < 5)
        errorSamples.push(err instanceof Error ? err.message : String(err));
      continue;
    }
    record(res.status, performance.now() - started);
    if (res.status === 201) {
      uploadedBytes += payload.length;
      const data = await res.json().catch(() => null);
      const id = data?.attachment?.id;
      if (id && !keep) {
        const delStarted = performance.now();
        try {
          const del = await request(`/api/attachments/${encodeURIComponent(id)}`, {
            method: 'DELETE',
          });
          record(del.status, performance.now() - delStarted, 'delete');
        } catch (err) {
          networkErrors += 1;
          if (errorSamples.length < 5)
            errorSamples.push(err instanceof Error ? err.message : String(err));
        }
      }
    }
  }
}

function summary() {
  uploadLatencies.sort((a, b) => a - b);
  deleteLatencies.sort((a, b) => a - b);
  return {
    target,
    user: username,
    requests: total,
    concurrency,
    sizeKb,
    keepAttachments: keep,
    statuses,
    networkErrors,
    uploadedBytes,
    uploadMs: {
      p50: Math.round(percentile(uploadLatencies, 50)),
      p95: Math.round(percentile(uploadLatencies, 95)),
      max: Math.round(uploadLatencies.at(-1) ?? 0),
    },
    deleteMs: {
      p50: Math.round(percentile(deleteLatencies, 50)),
      p95: Math.round(percentile(deleteLatencies, 95)),
      max: Math.round(deleteLatencies.at(-1) ?? 0),
    },
    errorSamples,
  };
}

try {
  const user = await login();
  console.log(
    `Sesión iniciada como ${user.username} (${user.role}). Ejecutando ${total} subidas...`,
  );
  let counter = 0;
  const nextIndex = () => counter++;
  await Promise.all(Array.from({ length: concurrency }, () => worker(nextIndex)));
  const out = summary();
  out.thresholds = { maxP95Ms, allowRateLimit };
  console.log(JSON.stringify(out, null, 2));
  const uploadOk = statuses['upload:201'] ?? 0;
  const rateLimited = statuses['upload:429'] ?? 0;
  const serverErrors = Object.entries(statuses).filter(
    ([key, count]) => key.includes(':5') && count > 0,
  );
  const fatalAuth = (statuses['upload:401'] ?? 0) + (statuses['upload:403'] ?? 0);
  const unexpected = Object.entries(statuses).filter(
    ([key, count]) =>
      count > 0 && key !== 'upload:201' && key !== 'upload:429' && key !== 'delete:204',
  );
  if (rateLimited > 0 && !allowRateLimit) {
    console.error(
      `Se recibieron ${rateLimited} respuestas 429 por el límite de subidas. Para medir capacidad, sube ATTACHMENT_RATE_LIMIT en staging (por ejemplo 10000) o pasa --allow-rate-limit si solo quieres validar el límite.`,
    );
    process.exit(1);
  }
  if (out.uploadMs.p95 > maxP95Ms) {
    console.error(
      `La latencia p95 de subida (${out.uploadMs.p95} ms) supera el umbral de ${maxP95Ms} ms.`,
    );
    process.exit(1);
  }
  if (
    networkErrors > 0 ||
    serverErrors.length > 0 ||
    fatalAuth > 0 ||
    unexpected.length > 0 ||
    uploadOk === 0
  ) {
    console.error(
      'La prueba terminó con errores de red, 5xx, autenticación, respuestas inesperadas o sin ninguna subida correcta.',
    );
    process.exit(1);
  }
  console.log(
    `OK: ${uploadOk} subidas correctas, p95 ${out.uploadMs.p95} ms (umbral ${maxP95Ms} ms)${rateLimited ? `, ${rateLimited} limitadas por rate limit` : ''}.`,
  );
} catch (err) {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
}
