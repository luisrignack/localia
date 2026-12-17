import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { randomBytes } from 'node:crypto';
import { after, test } from 'node:test';
import assert from 'node:assert/strict';

import {
  decryptBackup,
  encryptBackup,
  initBackupKeyFile,
  loadBackupKey,
  restoreEncryptedBackup,
  writeEncryptedBackup,
} from '../server/backup.ts';

const dirs: string[] = [];
function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  dirs.push(dir);
  return dir;
}

after(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

test('la clave de backup se genera, carga y rechaza longitudes incorrectas', () => {
  const dir = tempDir('localia-key-');
  const keyFile = join(dir, 'backup.key');
  initBackupKeyFile(keyFile);
  const key = loadBackupKey({ keyFile });
  assert.equal(key.length, 32);
  assert.equal(loadBackupKey({ key: key.toString('base64') }).equals(key), true);
  assert.equal(loadBackupKey({ key: key.toString('hex') }).equals(key), true);
  assert.throws(() => loadBackupKey({ key: 'demasiado-corta' }), /32 bytes/);
  assert.throws(() => initBackupKeyFile(keyFile), /Ya existe/);
});

test('cifra, descifra y detecta clave incorrecta o archivo alterado', () => {
  const key = randomBytes(32);
  const plain = Buffer.from('contenido sensible de Localia');
  const encrypted = encryptBackup(plain, key);
  assert.equal(encrypted.includes(plain), false, 'el texto plano no debe aparecer');
  assert.equal(decryptBackup(encrypted, key).toString(), plain.toString());

  assert.throws(() => decryptBackup(encrypted, randomBytes(32)), /clave incorrecta|alterado/);
  const tampered = Buffer.from(encrypted);
  tampered[tampered.length - 1] ^= 0xff;
  assert.throws(() => decryptBackup(tampered, key), /clave incorrecta|alterado/);
});

test('crea un backup cifrado y lo restaura con base de datos y documentos', () => {
  const source = tempDir('localia-src-');
  const target = tempDir('localia-dst-');
  const backupDir = tempDir('localia-bak-');

  const db = new DatabaseSync(join(source, 'localia.db'));
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE secretos (id INTEGER PRIMARY KEY, texto TEXT NOT NULL);
    INSERT INTO secretos (texto) VALUES ('mensaje-confidencial-backup');
  `);
  db.close();
  mkdirSync(join(source, 'documents'), { recursive: true });
  writeFileSync(join(source, 'documents', 'informe.docx'), 'docx-de-prueba');

  const keyFile = join(backupDir, 'backup.key');
  initBackupKeyFile(keyFile);
  const key = loadBackupKey({ keyFile });
  const outPath = join(backupDir, 'localia.lbackup');
  const result = writeEncryptedBackup({ dataDir: source, outPath, key });
  assert.equal(result.files.includes('localia.db'), true);
  assert.equal(result.files.includes('documents/informe.docx'), true);

  const raw = readFileSync(outPath);
  assert.equal(raw.includes(Buffer.from('mensaje-confidencial-backup')), false);
  assert.equal(raw.includes(Buffer.from('docx-de-prueba')), false);

  const restored = restoreEncryptedBackup({ inputPath: outPath, dataDir: target, key });
  assert.equal(restored.dbIncluded, true);
  assert.equal(restored.files, result.files.length);

  const copy = new DatabaseSync(join(target, 'localia.db'));
  const row = copy.prepare('SELECT texto FROM secretos').get() as { texto: string } | undefined;
  copy.close();
  assert.equal(row?.texto, 'mensaje-confidencial-backup');
  assert.equal(readFileSync(join(target, 'documents', 'informe.docx'), 'utf8'), 'docx-de-prueba');

  // Sin --force no pisa archivos existentes.
  assert.throws(
    () => restoreEncryptedBackup({ inputPath: outPath, dataDir: target, key }),
    /Ya existe/,
  );
  assert.equal(existsSync(join(target, 'localia.db')), true);
});
