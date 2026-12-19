// Servidor completo para la prueba E2E: Ollama simulado + Localia con un
// directorio de datos temporal. No requiere Ollama real ni red externa.
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const dataDir = mkdtempSync(join(tmpdir(), 'localia-e2e-'));
const appPort = Number(process.env.E2E_PORT ?? 4173);
const appUrl = `http://127.0.0.1:${appPort}`;

function json(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
}

function readBody(req) {
  return new Promise((resolveBody) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
    });
    req.on('end', () => {
      try {
        resolveBody(raw ? JSON.parse(raw) : {});
      } catch {
        resolveBody({});
      }
    });
  });
}

const model = 'gemma4:e2b-it-qat';
const mockOllama = createServer(async (req, res) => {
  const url = req.url?.split('?')[0] ?? '';
  if (req.method === 'GET' && url === '/api/version') {
    return json(res, 200, { version: '0.0.0-e2e' });
  }
  if (req.method === 'GET' && url === '/api/tags') {
    return json(res, 200, {
      models: [
        {
          name: model,
          modified_at: new Date().toISOString(),
          size: 1_000_000,
          details: {
            parameter_size: '2B',
            quantization_level: 'Q4',
            context_length: 8192,
            family: 'gemma4',
          },
          capabilities: ['completion', 'vision'],
        },
      ],
    });
  }
  if (req.method === 'GET' && url === '/api/ps') {
    return json(res, 200, { models: [] });
  }
  if (req.method === 'POST' && url === '/api/generate') {
    await readBody(req);
    return json(res, 200, { done: true });
  }
  if (req.method === 'POST' && url === '/api/chat') {
    const body = await readBody(req);
    const prompt = Array.isArray(body.messages) ? String(body.messages.at(-1)?.content ?? '') : '';
    const answer = /Word|PowerPoint|documento/i.test(prompt)
      ? '# Informe de prueba\n\nEste documento lo generó la prueba automática.'
      : 'Respuesta E2E: texto recibido correctamente.';

    res.writeHead(200, { 'content-type': 'application/x-ndjson' });
    const now = new Date().toISOString();
    res.write(
      JSON.stringify({
        model,
        created_at: now,
        message: { role: 'assistant', content: answer },
        done: false,
      }) + '\n',
    );
    res.write(
      JSON.stringify({
        model,
        created_at: now,
        message: { role: 'assistant', content: '' },
        done: true,
        done_reason: 'stop',
        total_duration: 10_000_000,
        prompt_eval_count: 5,
        eval_count: 10,
      }) + '\n',
    );
    res.end();
    return;
  }
  json(res, 404, { error: 'not found' });
});

await new Promise((resolveListen) => mockOllama.listen(0, '127.0.0.1', resolveListen));
const ollamaPort = mockOllama.address().port;

const child = spawn(process.execPath, ['server/index.ts'], {
  cwd: root,
  env: {
    ...process.env,
    NODE_ENV: 'production',
    HOST: '127.0.0.1',
    PORT: String(appPort),
    DATA_DIR: dataDir,
    WEB_DIR: join(root, 'dist'),
    OLLAMA_URL: `http://127.0.0.1:${ollamaPort}`,
    MODEL_PATTERN: '^(gemma4|minico-m2)',
    COOKIE_SECURE: '0',
    TRUST_PROXY: '0',
    TLS_CERT_FILE: '',
    TLS_KEY_FILE: '',
    LDAP_URL: '',
    LDAP_USER_BASE_DN: '',
    ENCRYPTED_VOLUME: '1',
    LOG_LEVEL: 'silent',
    SETUP_TOKEN: '',
  },
  stdio: ['ignore', 'inherit', 'inherit'],
});

let stopping = false;
function stop() {
  if (stopping) return;
  stopping = true;
  child.kill('SIGTERM');
  mockOllama.close();
  rmSync(dataDir, { recursive: true, force: true });
}
for (const signal of ['SIGINT', 'SIGTERM'])
  process.on(signal, () => {
    stop();
    process.exit(0);
  });
child.on('exit', (code) => {
  mockOllama.close();
  rmSync(dataDir, { recursive: true, force: true });
  process.exit(code ?? 0);
});

// Espera a que la app responda antes de dejar que Playwright abra el navegador.
const deadline = Date.now() + 30_000;
while (Date.now() < deadline) {
  try {
    const res = await fetch(`${appUrl}/api/status`);
    if (res.ok) {
      console.log(`E2E listo en ${appUrl}`);
      break;
    }
  } catch {
    /* aún arrancando */
  }
  await new Promise((r) => setTimeout(r, 200));
}
