import { spawn } from 'node:child_process';

const children = [];
let stopping = false;

function run(name, command, args, extraEnv = {}) {
  const child = spawn(command, args, {
    stdio: 'inherit',
    env: { ...process.env, ...extraEnv, FORCE_COLOR: '1' },
    shell: process.platform === 'win32',
  });
  child.on('exit', (code) => {
    if (stopping) return;
    if (code !== 0 && code !== null) {
      console.error(`[${name}] terminó con código ${code}`);
      shutdown(code ?? 1);
    }
  });
  children.push(child);
  return child;
}

function shutdown(code) {
  if (stopping) return;
  stopping = true;
  for (const child of children) {
    if (!child.killed) child.kill('SIGTERM');
  }
  setTimeout(() => process.exit(code), 120);
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));

// El backend de desarrollo escucha en 3001 con HTTPS para no chocar con la
// instancia que ya ocupa el 3000. Vite publica en https://localhost:9443 y
// reenvía /api a este puerto.
run('server', process.execPath, ['--watch', 'server/index.ts'], {
  PORT: '3001',
  TLS_CERT_FILE: 'certs/dev.crt',
  TLS_KEY_FILE: 'certs/dev.key',
  COOKIE_SECURE: '1',
});
run('web', 'npx', ['vite']);
