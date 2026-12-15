import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import { config } from './config.ts';

mkdirSync(config.dataDir, { recursive: true });

export const db = new DatabaseSync(join(config.dataDir, 'localia.db'));

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  PRAGMA busy_timeout = 5000;
  PRAGMA synchronous = NORMAL;
`);

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id            TEXT PRIMARY KEY,
    username      TEXT NOT NULL UNIQUE COLLATE NOCASE,
    display_name  TEXT NOT NULL DEFAULT '',
    password_hash TEXT NOT NULL,
    role          TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('admin','user')),
    source        TEXT NOT NULL DEFAULT 'local' CHECK (source IN ('local','ldap')),
    email         TEXT,
    disabled_at   TEXT,
    created_at    TEXT NOT NULL,
    last_login_at TEXT
  );

  CREATE TABLE IF NOT EXISTS sessions (
    id         TEXT PRIMARY KEY,
    user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    last_seen_at TEXT,
    ip         TEXT,
    user_agent TEXT
  );

  CREATE TABLE IF NOT EXISTS conversations (
    id            TEXT PRIMARY KEY,
    user_id       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title         TEXT NOT NULL DEFAULT '',
    model         TEXT NOT NULL,
    system_prompt TEXT NOT NULL DEFAULT '',
    temperature   REAL NOT NULL DEFAULT 0.8,
    num_ctx       INTEGER NOT NULL DEFAULT 8192,
    pinned        INTEGER NOT NULL DEFAULT 0,
    created_at    TEXT NOT NULL,
    updated_at    TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS messages (
    id              TEXT PRIMARY KEY,
    conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    role            TEXT NOT NULL CHECK (role IN ('user','assistant')),
    content         TEXT NOT NULL DEFAULT '',
    thinking        TEXT NOT NULL DEFAULT '',
    model           TEXT,
    stats           TEXT,
    stopped         INTEGER NOT NULL DEFAULT 0,
    created_at      TEXT NOT NULL,
    seq             INTEGER NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_messages_conv ON messages(conversation_id, seq);
  CREATE INDEX IF NOT EXISTS idx_conversations_user ON conversations(user_id, updated_at DESC);
  CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
  CREATE INDEX IF NOT EXISTS idx_sessions_exp ON sessions(expires_at);

  -- Ajustes globales (pares clave/valor). Por ahora solo guarda el modelo
  -- que usan los usuarios comunes (clave 'default_model').
  CREATE TABLE IF NOT EXISTS app_settings (
    key        TEXT PRIMARY KEY,
    value      TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS documents (
    id              TEXT PRIMARY KEY,
    user_id         TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    message_id      TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
    kind            TEXT NOT NULL CHECK (kind IN ('docx','pptx')),
    filename        TEXT NOT NULL,
    bytes           INTEGER NOT NULL,
    created_at      TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_documents_conv ON documents(conversation_id);
  CREATE INDEX IF NOT EXISTS idx_documents_msg ON documents(message_id);
  CREATE INDEX IF NOT EXISTS idx_documents_user ON documents(user_id);

  -- Archivos que sube el usuario para analizarlos. Documentos: se guarda
  -- solo el texto extraído. Imágenes: se guardan los bytes para enviarlos
  -- al modelo de visión. Sin mensaje todavía, conversation_id y message_id
  -- son NULL y la fila se borra si se abandona.
  CREATE TABLE IF NOT EXISTS attachments (
    id              TEXT PRIMARY KEY,
    user_id         TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    conversation_id TEXT REFERENCES conversations(id) ON DELETE CASCADE,
    message_id      TEXT REFERENCES messages(id) ON DELETE CASCADE,
    filename        TEXT NOT NULL,
    kind            TEXT NOT NULL CHECK (kind IN ('txt','docx','xlsx','pdf','png','jpg','webp','gif')),
    bytes           INTEGER NOT NULL,
    chars           INTEGER NOT NULL,
    truncated       INTEGER NOT NULL DEFAULT 0,
    text            TEXT NOT NULL,
    image_data      BLOB,
    created_at      TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_attachments_conv ON attachments(conversation_id);
  CREATE INDEX IF NOT EXISTS idx_attachments_msg ON attachments(message_id);
  CREATE INDEX IF NOT EXISTS idx_attachments_user ON attachments(user_id);

  -- Intentos fallidos de inicio de sesión. La clave es el nombre de usuario
  -- en minúsculas: al llegar a LOGIN_MAX_FAILS se fija locked_until.
  CREATE TABLE IF NOT EXISTS login_attempts (
    username     TEXT PRIMARY KEY,
    fails        INTEGER NOT NULL DEFAULT 0,
    locked_until TEXT,
    updated_at   TEXT NOT NULL
  );

  -- Registro de hechos de seguridad para el administrador. Nunca guarda
  -- contraseñas ni tokens: solo quién, qué, cuándo y desde dónde.
  CREATE TABLE IF NOT EXISTS audit_log (
    id              TEXT PRIMARY KEY,
    created_at      TEXT NOT NULL,
    actor_user_id   TEXT,
    actor_username  TEXT,
    event           TEXT NOT NULL,
    target_user_id  TEXT,
    target_username TEXT,
    ip              TEXT,
    user_agent      TEXT,
    detail          TEXT
  );

  CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_log(created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_audit_event ON audit_log(event, created_at DESC);
`);

// Migración: enlaces públicos para compartir conversaciones.
const conversationColumns = db.prepare('PRAGMA table_info(conversations)').all() as Array<{ name: string }>;
if (!conversationColumns.some((column) => column.name === 'share_token')) {
  db.exec('ALTER TABLE conversations ADD COLUMN share_token TEXT');
}
db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_conversations_share ON conversations(share_token);');

// Migración: el enlace público se guarda como hash (SHA-256) con fecha de
// vencimiento. Los tokens antiguos en texto claro se convierten a hash y
// se borra el texto; nunca se vuelve a guardar el token en la base.
const shareHashOf = (value: string): string => createHash('sha256').update(value).digest('hex');
if (!conversationColumns.some((column) => column.name === 'share_token_hash')) {
  db.exec('ALTER TABLE conversations ADD COLUMN share_token_hash TEXT');
}
if (!conversationColumns.some((column) => column.name === 'share_expires_at')) {
  db.exec('ALTER TABLE conversations ADD COLUMN share_expires_at TEXT');
}
db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_conversations_share_hash ON conversations(share_token_hash);');
const legacyShares = db
  .prepare('SELECT id, share_token FROM conversations WHERE share_token IS NOT NULL AND share_token_hash IS NULL')
  .all() as Array<{ id: string; share_token: string }>;
if (legacyShares.length) {
  const legacyExpiry = new Date(Date.now() + 30 * 86_400_000).toISOString();
  const fix = db.prepare(
    'UPDATE conversations SET share_token_hash = ?, share_expires_at = ?, share_token = NULL WHERE id = ?'
  );
  for (const row of legacyShares) fix.run(shareHashOf(row.share_token), legacyExpiry, row.id);
}

// Migración: cuentas desactivadas por un administrador (disabled_at).
const userColumns = db.prepare('PRAGMA table_info(users)').all() as Array<{ name: string }>;
if (!userColumns.some((column) => column.name === 'source')) {
  db.exec("ALTER TABLE users ADD COLUMN source TEXT NOT NULL DEFAULT 'local'");
}
if (!userColumns.some((column) => column.name === 'email')) {
  db.exec('ALTER TABLE users ADD COLUMN email TEXT');
}
if (!userColumns.some((column) => column.name === 'disabled_at')) {
  db.exec('ALTER TABLE users ADD COLUMN disabled_at TEXT');
}

// Migración: última actividad de la sesión, para cerrar por inactividad.
// Las sesiones viejas reciben de gracia el momento de la migración.
const sessionColumns = db.prepare('PRAGMA table_info(sessions)').all() as Array<{ name: string }>;
if (!sessionColumns.some((column) => column.name === 'last_seen_at')) {
  db.exec('ALTER TABLE sessions ADD COLUMN last_seen_at TEXT');
  db.prepare('UPDATE sessions SET last_seen_at = ? WHERE last_seen_at IS NULL').run(new Date().toISOString());
}
db.exec('CREATE INDEX IF NOT EXISTS idx_sessions_idle ON sessions(last_seen_at)');

// Migración: adjuntos con imagen. La tabla antigua solo aceptaba documentos
// (CHECK de kind) y no tenía la columna image_data. Se reconstruye la tabla
// para ampliar el CHECK y conservar los datos.
const attachmentColumns = db.prepare('PRAGMA table_info(attachments)').all() as Array<{ name: string }>;
if (attachmentColumns.length > 0 && !attachmentColumns.some((column) => column.name === 'image_data')) {
  db.exec(`
    BEGIN IMMEDIATE;
    CREATE TABLE attachments_new (
      id              TEXT PRIMARY KEY,
      user_id         TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      conversation_id TEXT REFERENCES conversations(id) ON DELETE CASCADE,
      message_id      TEXT REFERENCES messages(id) ON DELETE CASCADE,
      filename        TEXT NOT NULL,
      kind            TEXT NOT NULL CHECK (kind IN ('txt','docx','xlsx','pdf','png','jpg','webp','gif')),
      bytes           INTEGER NOT NULL,
      chars           INTEGER NOT NULL,
      truncated       INTEGER NOT NULL DEFAULT 0,
      text            TEXT NOT NULL,
      image_data      BLOB,
      created_at      TEXT NOT NULL
    );
    INSERT INTO attachments_new (id, user_id, conversation_id, message_id, filename, kind, bytes, chars, truncated, text, image_data, created_at)
      SELECT id, user_id, conversation_id, message_id, filename, kind, bytes, chars, truncated, text, NULL, created_at FROM attachments;
    DROP TABLE attachments;
    ALTER TABLE attachments_new RENAME TO attachments;
    CREATE INDEX IF NOT EXISTS idx_attachments_conv ON attachments(conversation_id);
    CREATE INDEX IF NOT EXISTS idx_attachments_msg ON attachments(message_id);
    CREATE INDEX IF NOT EXISTS idx_attachments_user ON attachments(user_id);
    COMMIT;
  `);
}

export const nowIso = (): string => new Date().toISOString();
export const uid = (): string => randomUUID();

export function tx<T>(fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const out = fn();
    db.exec('COMMIT');
    return out;
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      /* la transacción ya podía estar cerrada */
    }
    throw err;
  }
}
