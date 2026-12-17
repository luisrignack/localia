import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { randomBytes, createCipheriv, createDecipheriv } from 'node:crypto';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync, gunzipSync } from 'node:zlib';
import { DatabaseSync } from 'node:sqlite';

const MAGIC = Buffer.from('LOCALIA-BACKUP-V1\n', 'ascii');
const IV_LENGTH = 12;
const TAG_LENGTH = 16;
const PAYLOAD_FORMAT = 'localia-data-v1';

interface SerializedPayload {
  format: string;
  createdAt: string;
  files: Array<{ path: string; mode: number; data: string }>;
}

function parseKeyMaterial(value: string): Buffer {
  const text = value.trim();
  if (/^[0-9a-fA-F]{64}$/.test(text)) return Buffer.from(text, 'hex');
  try {
    const decoded = Buffer.from(text, 'base64');
    if (decoded.length === 32) return decoded;
  } catch {
    /* se prueba como texto crudo */
  }
  const raw = Buffer.from(value, 'utf8');
  if (raw.length === 32) return raw;
  throw new Error('La clave de backup debe tener 32 bytes en base64, hexadecimal o texto crudo');
}

/** Carga la clave de 256 bits desde BACKUP_KEY / BACKUP_KEY_FILE o argumentos. */
export function loadBackupKey(options: { key?: string; keyFile?: string } = {}): Buffer {
  const keyFile = options.keyFile ?? process.env.BACKUP_KEY_FILE;
  if (keyFile) {
    if (!existsSync(keyFile)) throw new Error(`No existe el archivo de clave: ${keyFile}`);
    const bytes = readFileSync(keyFile);
    if (bytes.length === 32) return bytes;
    return parseKeyMaterial(bytes.toString('utf8'));
  }
  const key = options.key ?? process.env.BACKUP_KEY;
  if (!key) {
    throw new Error(
      'Falta la clave de backup: define BACKUP_KEY_FILE (recomendado) o BACKUP_KEY (32 bytes en base64/hex).',
    );
  }
  return parseKeyMaterial(key);
}

export function initBackupKeyFile(outPath: string, force = false): string {
  if (existsSync(outPath) && !force) {
    throw new Error(`Ya existe ${outPath}; usa --force para reemplazarla`);
  }
  mkdirSync(dirname(resolve(outPath)), { recursive: true });
  const key = randomBytes(32).toString('base64');
  writeFileSync(outPath, `${key}\n`, { mode: 0o600 });
  chmodSync(outPath, 0o600);
  return outPath;
}

/** AES-256-GCM: MAGIC || IV(12) || TAG(16) || ciphertext. */
export function encryptBackup(plain: Buffer, key: Buffer): Buffer {
  if (key.length !== 32) throw new Error('La clave debe tener exactamente 32 bytes');
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(MAGIC);
  const ciphertext = Buffer.concat([cipher.update(plain), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([MAGIC, iv, tag, ciphertext]);
}

export function decryptBackup(encrypted: Buffer, key: Buffer): Buffer {
  if (key.length !== 32) throw new Error('La clave debe tener exactamente 32 bytes');
  const header = MAGIC.length + IV_LENGTH + TAG_LENGTH;
  if (encrypted.length < header || !encrypted.subarray(0, MAGIC.length).equals(MAGIC)) {
    throw new Error('El archivo no es una copia de seguridad de Localia o está dañado');
  }
  const iv = encrypted.subarray(MAGIC.length, MAGIC.length + IV_LENGTH);
  const tag = encrypted.subarray(MAGIC.length + IV_LENGTH, header);
  const ciphertext = encrypted.subarray(header);
  try {
    const decipher = createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAAD(MAGIC);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  } catch {
    throw new Error('No se pudo descifrar la copia: clave incorrecta o archivo alterado');
  }
}

function walkFiles(root: string, current: string, out: Array<{ rel: string; full: string }>): void {
  const entries = readdirSync(current, { withFileTypes: true }).sort((a, b) =>
    a.name.localeCompare(b.name),
  );
  for (const entry of entries) {
    const full = join(current, entry.name);
    if (entry.isDirectory()) {
      walkFiles(root, full, out);
    } else if (entry.isFile()) {
      const rel = relative(root, full).split(sep).join('/');
      out.push({ rel, full });
    }
  }
}

/** Arma un paquete gzip con la copia consistente de SQLite y el resto de archivos. */
export function buildBackupPayload(dataDir: string): { plain: Buffer; files: string[] } {
  const root = resolve(dataDir);
  if (!existsSync(root)) throw new Error(`No existe el directorio de datos: ${root}`);

  const tempDir = mkdtempSync(join(tmpdir(), 'localia-backup-'));
  try {
    const files: SerializedPayload['files'] = [];
    const sourceDb = join(root, 'localia.db');
    if (existsSync(sourceDb)) {
      const snapshot = join(tempDir, 'localia.db');
      const db = new DatabaseSync(sourceDb);
      try {
        const escaped = snapshot.replaceAll("'", "''");
        db.exec(`VACUUM INTO '${escaped}'`);
      } finally {
        db.close();
      }
      files.push({
        path: 'localia.db',
        mode: 0o600,
        data: readFileSync(snapshot).toString('base64'),
      });
    }

    const found: Array<{ rel: string; full: string }> = [];
    walkFiles(root, root, found);
    const skipped = new Set(['localia.db', 'localia.db-wal', 'localia.db-shm']);
    for (const item of found) {
      if (skipped.has(item.rel)) continue;
      const mode = statSync(item.full).mode & 0o777;
      files.push({
        path: item.rel,
        mode,
        data: readFileSync(item.full).toString('base64'),
      });
    }

    const payload: SerializedPayload = {
      format: PAYLOAD_FORMAT,
      createdAt: new Date().toISOString(),
      files,
    };
    const plain = gzipSync(Buffer.from(JSON.stringify(payload), 'utf8'), { level: 9 });
    return { plain, files: files.map((file) => file.path) };
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
}

export function writeEncryptedBackup(input: { dataDir: string; outPath: string; key: Buffer }): {
  outPath: string;
  bytes: number;
  files: string[];
} {
  const { plain, files } = buildBackupPayload(input.dataDir);
  const encrypted = encryptBackup(plain, input.key);
  const outPath = resolve(input.outPath);
  mkdirSync(dirname(outPath), { recursive: true });
  const tmp = `${outPath}.tmp-${process.pid}`;
  writeFileSync(tmp, encrypted, { mode: 0o600 });
  chmodSync(tmp, 0o600);
  renameSync(tmp, outPath);
  return { outPath, bytes: encrypted.length, files };
}

export function restoreEncryptedBackup(input: {
  inputPath: string;
  dataDir: string;
  key: Buffer;
  force?: boolean;
}): { files: number; dbIncluded: boolean } {
  const encrypted = readFileSync(input.inputPath);
  const plain = decryptBackup(encrypted, input.key);
  let payload: SerializedPayload;
  try {
    payload = JSON.parse(gunzipSync(plain).toString('utf8')) as SerializedPayload;
  } catch {
    throw new Error('El contenido de la copia no es un paquete válido de Localia');
  }
  if (payload?.format !== PAYLOAD_FORMAT || !Array.isArray(payload.files)) {
    throw new Error('Formato de copia no reconocido');
  }

  const root = resolve(input.dataDir);
  mkdirSync(root, { recursive: true });
  const resolvedRoot = resolve(root);
  let count = 0;
  let dbIncluded = false;

  // Se valida todo antes de escribir para no dejar restauraciones a medias.
  for (const file of payload.files) {
    if (!file || typeof file.path !== 'string' || typeof file.data !== 'string') {
      throw new Error('Entrada inválida en la copia de seguridad');
    }
    if (
      file.path.startsWith('/') ||
      file.path.includes('\\') ||
      file.path.split('/').includes('..')
    ) {
      throw new Error(`Ruta no permitida en la copia: ${file.path}`);
    }
    const dest = resolve(resolvedRoot, file.path);
    if (dest !== resolvedRoot && !dest.startsWith(`${resolvedRoot}${sep}`)) {
      throw new Error(`Ruta fuera del directorio de datos: ${file.path}`);
    }
    if (existsSync(dest) && !input.force) {
      throw new Error(`Ya existe ${dest}; usa --force para sobrescribir`);
    }
  }

  // Si se sobrescribe una base existente, los WAL/SHM antiguos podrían
  // corromper la restauración: se eliminan antes de escribir el snapshot.
  if (payload.files.some((file) => file.path === 'localia.db')) {
    for (const suffix of ['-wal', '-shm']) {
      rmSync(join(resolvedRoot, `localia.db${suffix}`), { force: true });
    }
  }

  for (const file of payload.files) {
    const dest = resolve(resolvedRoot, file.path);
    mkdirSync(dirname(dest), { recursive: true });
    const buffer = Buffer.from(file.data, 'base64');
    writeFileSync(dest, buffer, { mode: Number.isInteger(file.mode) ? file.mode & 0o777 : 0o600 });
    try {
      chmodSync(dest, Number.isInteger(file.mode) ? file.mode & 0o777 : 0o600);
    } catch {
      /* sistemas de archivos sin permisos POSIX */
    }
    count += 1;
    if (file.path === 'localia.db') dbIncluded = true;
  }

  return { files: count, dbIncluded };
}

function parseFlags(args: string[]): Record<string, string | boolean> {
  const flags: Record<string, string | boolean> = {};
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--force') {
      flags.force = true;
    } else if (arg.startsWith('--')) {
      const value = args[i + 1];
      if (value === undefined || value.startsWith('--')) throw new Error(`Falta valor para ${arg}`);
      flags[arg.slice(2)] = value;
      i += 1;
    }
  }
  return flags;
}

async function main(argv: string[]): Promise<void> {
  const [command, ...rest] = argv;
  const flags = parseFlags(rest);
  const dataDir = String(flags['data-dir'] ?? process.env.DATA_DIR ?? 'data');
  const keyOptions = {
    keyFile:
      typeof flags['key-file'] === 'string' ? flags['key-file'] : process.env.BACKUP_KEY_FILE,
    key: process.env.BACKUP_KEY,
  };

  if (command === 'init-key') {
    const out = String(flags.out ?? process.env.BACKUP_KEY_FILE ?? 'backup.key');
    const path = initBackupKeyFile(out, flags.force === true);
    console.log(
      `Clave de backup creada en ${path} (permisos 600). Guárdala también fuera de esta máquina.`,
    );
    return;
  }

  if (command === 'backup') {
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const out = String(flags.out ?? join('backups', `localia-${timestamp}.lbackup`));
    const key = loadBackupKey(keyOptions);
    const result = writeEncryptedBackup({ dataDir, outPath: out, key });
    console.log(
      `Copia cifrada creada: ${result.outPath} (${result.bytes} bytes, ${result.files.length} archivos${result.files.includes('localia.db') ? ', con base de datos' : ', sin base de datos'})`,
    );
    return;
  }

  if (command === 'restore') {
    const inputPath = String(flags.in ?? flags['input-file'] ?? '');
    if (!inputPath) throw new Error('Indica --in <archivo.lbackup>');
    const key = loadBackupKey(keyOptions);
    const result = restoreEncryptedBackup({
      inputPath,
      dataDir,
      key,
      force: flags.force === true,
    });
    console.log(
      `Copia restaurada en ${resolve(dataDir)}: ${result.files} archivos${result.dbIncluded ? ' (incluye localia.db)' : ' (sin localia.db)'}`,
    );
    return;
  }

  console.log(`Uso:
  node server/backup.ts init-key [--out backup.key] [--force]
  node server/backup.ts backup [--data-dir data] [--out backups/localia.lbackup] [--key-file backup.key]
  node server/backup.ts restore --in <archivo.lbackup> [--data-dir data] [--key-file backup.key] [--force]

Variables: BACKUP_KEY_FILE (ruta a clave de 32 bytes) o BACKUP_KEY (base64/hex).
`);
  if (command && command !== '--help' && command !== '-h') process.exitCode = 1;
}

const isMain =
  Boolean(process.argv[1]) && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  main(process.argv.slice(2)).catch((err) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}
