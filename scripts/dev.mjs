import { spawn } from 'node:child_process';

const children = [];
let stopping = false;

function run(name, command, args) {
  const child = spawn(command, args, {
    stdio: 'inherit',
    env: { ...process.env, FORCE_COLOR: '1' },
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

run('server', process.execPath, ['--watch', 'server/index.ts']);
run('web', 'npx', ['vite']);
