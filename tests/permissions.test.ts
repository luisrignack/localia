import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import assert from 'node:assert/strict';

// Directorio padre permisivo a propósito: la aplicación debe endurecerlo.
const parent = mkdtempSync(join(tmpdir(), 'localia-perms-'));
const dataDir = join(parent, 'data');
mkdirSync(dataDir, { recursive: true });
chmodSync(dataDir, 0o777);

process.env.DATA_DIR = dataDir;
process.env.OLLAMA_URL = 'http://127.0.0.1:9';
process.env.LOG_LEVEL = 'silent';
process.env.NODE_ENV = 'test';

const { db } = await import('../server/db.ts');
const store = await import('../server/store.ts');
const documents = await import('../server/documents/store.ts');

after(() => {
  db.close();
  rmSync(parent, { recursive: true, force: true });
});

const posix = process.platform !== 'win32';

test('el directorio de datos y la base quedan privados', () => {
  if (!posix) return;
  assert.equal(statSync(dataDir).mode & 0o777, 0o700);
  assert.equal(statSync(join(dataDir, 'localia.db')).mode & 0o777, 0o600);
  for (const suffix of ['-wal', '-shm']) {
    const file = join(dataDir, `localia.db${suffix}`);
    if (existsSync(file)) assert.equal(statSync(file).mode & 0o777, 0o600);
  }
});

test('los documentos generados se crean con permisos privados', () => {
  if (!posix) return;
  const dir = join(dataDir, 'documents');
  assert.equal(statSync(dir).mode & 0o777, 0o700);

  const user = store.createUser({
    username: 'permisos.test',
    passwordHash: 'scrypt$1$1$1$00$00',
    role: 'user',
  });
  const conversation = store.createConversation({
    userId: user.id,
    model: 'gemma4:e2b-it-qat',
  });
  const message = store.addMessage({
    conversationId: conversation.id,
    role: 'assistant',
    content: 'contenido',
  });

  const saved = documents.saveDocument({
    userId: user.id,
    conversationId: conversation.id,
    messageId: message.id,
    kind: 'docx',
    buffer: Buffer.from('contenido'),
    title: 'Documento de prueba',
  });
  assert.equal(statSync(documents.documentPath(saved.id, 'docx')).mode & 0o777, 0o600);
});
