import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import assert from 'node:assert/strict';

// Aísla la base de datos y evita llamadas reales a Ollama.
const dataDir = mkdtempSync(join(tmpdir(), 'localia-unit-'));
process.env.DATA_DIR = dataDir;
process.env.OLLAMA_URL = 'http://127.0.0.1:9';
process.env.LOG_LEVEL = 'silent';

const { hashPassword, verifyPassword } = await import('../server/auth.ts');
const { fitToContext } = await import('../server/routes/conversations.ts');
const { db } = await import('../server/db.ts');

after(() => {
  db.close();
  rmSync(dataDir, { recursive: true, force: true });
});

test('las contraseñas se guardan con scrypt y se verifican', () => {
  const hash = hashPassword('correcta-horse-battery');
  assert.match(hash, /^scrypt\$\d+\$\d+\$\d+\$[0-9a-f]+\$[0-9a-f]+$/);
  assert.equal(verifyPassword('correcta-horse-battery', hash), true);
  assert.equal(verifyPassword('otra-cosa', hash), false);
});

test('dos hashes de la misma contraseña usan sales distintas', () => {
  const a = hashPassword('misma-contraseña');
  const b = hashPassword('misma-contraseña');
  assert.notEqual(a, b);
  assert.equal(verifyPassword('misma-contraseña', a), true);
  assert.equal(verifyPassword('misma-contraseña', b), true);
});

test('un hash corrupto no autentica', () => {
  assert.equal(verifyPassword('x', ''), false);
  assert.equal(verifyPassword('x', 'scrypt$1$2$3$zz$zz'), false);
  assert.equal(verifyPassword('x', 'bcrypt$1$2$3$aa$bb'), false);
});

test('fitToContext conserva el mensaje más reciente al recortar', () => {
  const messages = Array.from({ length: 4 }, (_, i) => ({
    role: i % 2 === 0 ? 'user' : 'assistant',
    content: `mensaje-${i}-`.padEnd(4000, 'x'),
  }));

  const kept = fitToContext(messages, 512);
  assert.equal(kept.length, 1);
  assert.equal(kept[0], messages[3]);
});

test('fitToContext no toca un historial que cabe', () => {
  const messages = [
    { role: 'user', content: 'hola' },
    { role: 'assistant', content: 'buenas' },
  ];
  assert.deepEqual(fitToContext(messages, 8192), messages);
});

test('fitToContext siempre conserva al menos un mensaje', () => {
  const huge = [{ role: 'user', content: 'x'.repeat(500_000) }];
  assert.deepEqual(fitToContext(huge, 2048), huge);
});
