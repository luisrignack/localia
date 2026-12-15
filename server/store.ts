import { db, nowIso, uid } from './db.ts';

export type Role = 'admin' | 'user';
export type AuthSource = 'local' | 'ldap';

export interface UserRow {
  id: string;
  username: string;
  display_name: string;
  password_hash: string;
  role: Role;
  source: AuthSource;
  email: string | null;
  disabled_at?: string | null;
  created_at: string;
  last_login_at: string | null;
}

export interface PublicUser {
  id: string;
  username: string;
  displayName: string;
  role: Role;
  source: AuthSource;
  email: string | null;
  disabled: boolean;
  createdAt: string;
  lastLoginAt: string | null;
  /** Si la cuenta está bloqueada por fallos, fecha/hora en que termina el bloqueo. */
  lockedUntil: string | null;
  /** Última vez que se bloqueó la cuenta por fallos (registro de seguridad). */
  lastLockAt: string | null;
}

export interface Conversation {
  id: string;
  title: string;
  model: string;
  systemPrompt: string;
  temperature: number;
  numCtx: number;
  pinned: boolean;
  shareToken: string | null;
  /** Fecha de vencimiento del enlace público activo; null si no hay enlace. */
  shareExpiresAt: string | null;
  createdAt: string;
  updatedAt: string;
  preview?: string;
  messageCount?: number;
}

export interface Message {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  thinking: string;
  model: string | null;
  stats: Record<string, unknown> | null;
  stopped: boolean;
  createdAt: string;
  seq: number;
}

export interface DocumentRecord {
  id: string;
  userId: string;
  conversationId: string;
  messageId: string;
  kind: 'docx' | 'pptx';
  filename: string;
  bytes: number;
  createdAt: string;
}

export type AttachmentKind =
  | 'txt'
  | 'docx'
  | 'xlsx'
  | 'pdf'
  | 'png'
  | 'jpg'
  | 'webp'
  | 'gif';

export interface AttachmentRecord {
  id: string;
  userId: string;
  conversationId: string | null;
  messageId: string | null;
  filename: string;
  kind: AttachmentKind;
  bytes: number;
  chars: number;
  truncated: boolean;
  text: string;
  imageData: Buffer | null;
  createdAt: string;
}

const toPublicUser = (row: UserRow): PublicUser => ({
  id: row.id,
  username: row.username,
  displayName: row.display_name || row.username,
  role: row.role,
  source: row.source === 'ldap' ? 'ldap' : 'local',
  email: row.email ?? null,
  disabled: Boolean(row.disabled_at),
  createdAt: row.created_at,
  lastLoginAt: row.last_login_at,
  lockedUntil: null,
  lastLockAt: null,
});

/* ------------------------------------------------------------------ */
/* Usuarios                                                            */
/* ------------------------------------------------------------------ */

export function countUsers(): number {
  const row = db.prepare('SELECT COUNT(*) AS n FROM users').get() as { n: number };
  return row.n;
}

export function countAdmins(): number {
  const row = db.prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'admin'").get() as { n: number };
  return row.n;
}

export function createUser(input: {
  username: string;
  displayName?: string;
  passwordHash: string;
  role?: Role;
  source?: AuthSource;
  email?: string | null;
}): PublicUser {
  const id = uid();
  db.prepare(
    `INSERT INTO users (id, username, display_name, password_hash, role, source, email, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    input.username,
    input.displayName ?? input.username,
    input.passwordHash,
    input.role ?? 'user',
    input.source ?? 'local',
    input.email ?? null,
    nowIso()
  );
  return getUserById(id)!;
}

/**
 * Alta o actualización de una cuenta LDAP tras un bind correcto. El rol se
 * conserva: si un administrador ya la ascendió, sigue siendo administradora.
 */
export function upsertLdapUser(input: {
  username: string;
  displayName: string;
  email: string | null;
}): PublicUser {
  const existing = findUserByUsername(input.username);
  if (!existing) {
    return createUser({
      username: input.username,
      displayName: input.displayName,
      passwordHash: '',
      role: 'user',
      source: 'ldap',
      email: input.email,
    });
  }

  db.prepare('UPDATE users SET display_name = ?, email = ? WHERE id = ?').run(
    input.displayName,
    input.email,
    existing.id
  );
  return getUserById(existing.id)!;
}

export function getUserById(id: string): PublicUser | null {
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as UserRow | undefined;
  if (!row) return null;
  const user = toPublicUser(row);
  const lock = getLoginLockInfo(row.username);
  user.lockedUntil = lock.lockedUntil;
  user.lastLockAt = lock.lastLockAt;
  return user;
}

export function findUserByUsername(username: string): UserRow | null {
  return (db.prepare('SELECT * FROM users WHERE username = ? COLLATE NOCASE').get(username) as UserRow | undefined) ?? null;
}

export function listUsers(): PublicUser[] {
  const rows = db.prepare('SELECT * FROM users ORDER BY created_at ASC').all() as unknown as UserRow[];
  return rows.map((row) => {
    const user = toPublicUser(row);
    const lock = getLoginLockInfo(row.username);
    user.lockedUntil = lock.lockedUntil;
    user.lastLockAt = lock.lastLockAt;
    return user;
  });
}

export function touchLogin(id: string): void {
  db.prepare('UPDATE users SET last_login_at = ? WHERE id = ?').run(nowIso(), id);
}

export function setPassword(id: string, passwordHash: string): void {
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(passwordHash, id);
}

export function setRole(id: string, role: Role): void {
  db.prepare('UPDATE users SET role = ? WHERE id = ?').run(role, id);
}

export function deleteUser(id: string): void {
  db.prepare('DELETE FROM users WHERE id = ?').run(id);
}

/** Activa o desactiva una cuenta. Al desactivar se cierran sus sesiones. */
export function setUserDisabled(id: string, disabled: boolean): PublicUser | null {
  db.prepare('UPDATE users SET disabled_at = ? WHERE id = ?').run(disabled ? nowIso() : null, id);
  if (disabled) deleteUserSessions(id);
  return getUserById(id);
}

/* ------------------------------------------------------------------ */
/* Registro de hechos de seguridad (auditoría)                        */
/* ------------------------------------------------------------------ */

export type AuditEvent =
  | 'login_ok'
  | 'login_fail'
  | 'login_blocked'
  | 'logout'
  | 'user_created'
  | 'user_disabled'
  | 'user_enabled'
  | 'user_deleted'
  | 'role_changed'
  | 'password_reset'
  | 'password_changed'
  | 'share_created'
  | 'share_revoked'
  | 'share_access'
  | 'share_expired'
  | 'account_locked'
  | 'account_unlock'
  | 'attachment_rejected'
  | 'default_model_changed';

export interface AuditEntry {
  id: string;
  createdAt: string;
  actorUserId: string | null;
  actorUsername: string | null;
  event: AuditEvent;
  targetUserId: string | null;
  targetUsername: string | null;
  ip: string | null;
  userAgent: string | null;
  detail: string | null;
}

const mapAudit = (row: Record<string, unknown>): AuditEntry => ({
  id: String(row.id),
  createdAt: String(row.created_at),
  actorUserId: row.actor_user_id ? String(row.actor_user_id) : null,
  actorUsername: String(row.actor_username ?? '') || null,
  event: String(row.event) as AuditEvent,
  targetUserId: row.target_user_id ? String(row.target_user_id) : null,
  targetUsername: String(row.target_username ?? '') || null,
  ip: row.ip ? String(row.ip) : null,
  userAgent: row.user_agent ? String(row.user_agent) : null,
  detail: row.detail ? String(row.detail) : null,
});

/** Guarda un hecho de seguridad. Nunca recibe contraseñas ni tokens. */
export function audit(input: {
  event: AuditEvent;
  actorUserId?: string | null;
  actorUsername?: string | null;
  targetUserId?: string | null;
  targetUsername?: string | null;
  ip?: string | null;
  userAgent?: string | null;
  detail?: string | null;
}): void {
  try {
    db.prepare(
      `INSERT INTO audit_log (id, created_at, actor_user_id, actor_username, event,
                              target_user_id, target_username, ip, user_agent, detail)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      uid(),
      nowIso(),
      input.actorUserId ?? null,
      (input.actorUsername ?? '').slice(0, 120) || null,
      input.event,
      input.targetUserId ?? null,
      (input.targetUsername ?? '').slice(0, 120) || null,
      input.ip ?? null,
      (input.userAgent ?? '').slice(0, 300) || null,
      (input.detail ?? '').slice(0, 400) || null
    );
  } catch (err) {
    console.error('No se pudo guardar el registro de auditoría:', err);
  }
}

export function listAudit(limit = 300): AuditEntry[] {
  const safeLimit = Math.max(1, Math.min(1000, Math.floor(limit) || 300));
  const rows = db
    .prepare('SELECT * FROM audit_log ORDER BY created_at DESC LIMIT ?')
    .all(safeLimit) as Record<string, unknown>[];
  return rows.map(mapAudit);
}

/* ------------------------------------------------------------------ */
/* Bloqueo de inicio de sesión tras fallos                            */
/* ------------------------------------------------------------------ */

export function loginKey(username: string): string {
  return username.trim().toLowerCase();
}

export function getLoginAttempt(username: string): { fails: number; lockedUntil: string | null } | null {
  const row = db.prepare('SELECT fails, locked_until FROM login_attempts WHERE username = ?').get(loginKey(username)) as
    | { fails: number; locked_until: string | null }
    | undefined;
  if (!row) return null;
  return { fails: Number(row.fails), lockedUntil: row.locked_until ?? null };
}

/** ¿Está bloqueado ahora? Devuelve los minutos que faltan, o null si no. */
export function loginLockRemainingMs(username: string): number {
  const attempt = getLoginAttempt(username);
  if (!attempt?.lockedUntil) return null as unknown as number;
  const left = new Date(attempt.lockedUntil).getTime() - Date.now();
  return left > 0 ? left : 0;
}

/** Suma un fallo; si llega al máximo, bloquea. Devuelve el estado nuevo. */
export function recordLoginFailure(
  username: string,
  maxFails: number,
  lockMinutes: number
): { fails: number; lockedUntil: string | null } {
  const key = loginKey(username);
  const now = new Date();
  const existing = getLoginAttempt(username);
  const stillLocked = existing?.lockedUntil && new Date(existing.lockedUntil).getTime() > now.getTime();
  const fails = stillLocked ? existing!.fails : (existing?.fails ?? 0) + 1;
  const lockedUntil = stillLocked
    ? existing!.lockedUntil
    : fails >= maxFails
      ? new Date(now.getTime() + lockMinutes * 60_000).toISOString()
      : null;
  db.prepare(
    `INSERT INTO login_attempts (username, fails, locked_until, updated_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(username) DO UPDATE SET fails = excluded.fails,
       locked_until = excluded.locked_until, updated_at = excluded.updated_at`
  ).run(key, fails, lockedUntil, now.toISOString());
  return { fails, lockedUntil };
}

export function clearLoginFailures(username: string): void {
  db.prepare('DELETE FROM login_attempts WHERE username = ?').run(loginKey(username));
}

/** Quita el bloqueo de una cuenta (lo hace el administrador). */
export function unlockLogin(username: string): boolean {
  const info = db.prepare('DELETE FROM login_attempts WHERE username = ?').run(loginKey(username));
  return Number(info.changes) > 0;
}

/** Información de bloqueo para mostrar en el panel de administración. */
export function getLoginLockInfo(username: string): { lockedUntil: string | null; lastLockAt: string | null } {
  const attempt = getLoginAttempt(username);
  const now = Date.now();
  const lockedUntil =
    attempt?.lockedUntil && new Date(attempt.lockedUntil).getTime() > now ? attempt.lockedUntil : null;
  const row = db
    .prepare(
      "SELECT created_at FROM audit_log WHERE event = 'account_locked' AND target_username = ? COLLATE NOCASE ORDER BY created_at DESC LIMIT 1"
    )
    .get(username) as { created_at: string } | undefined;
  return { lockedUntil, lastLockAt: row?.created_at ?? null };
}

/* ------------------------------------------------------------------ */
/* Sesiones                                                            */
/* ------------------------------------------------------------------ */

export function insertSession(
  id: string,
  userId: string,
  createdAt: string,
  expiresAt: string,
  ip: string | null,
  userAgent: string | null
): void {
  db.prepare(
    'INSERT INTO sessions (id, user_id, created_at, expires_at, last_seen_at, ip, user_agent) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).run(id, userId, createdAt, expiresAt, createdAt, ip, userAgent);
}

export function getSession(id: string): { sessionId: string; expiresAt: string; lastSeenAt: string | null; user: PublicUser } | null {
  const row = db
    .prepare(
      `SELECT s.id AS sid, s.expires_at AS sexp, s.last_seen_at AS slast, u.*
         FROM sessions s JOIN users u ON u.id = s.user_id
        WHERE s.id = ?`
    )
    .get(id) as (UserRow & { sid: string; sexp: string; slast: string | null }) | undefined;

  if (!row) return null;
  return { sessionId: row.sid, expiresAt: row.sexp, lastSeenAt: row.slast ?? null, user: toPublicUser(row) };
}

export function touchSession(id: string, expiresAt: string): void {
  db.prepare('UPDATE sessions SET expires_at = ?, last_seen_at = ? WHERE id = ?').run(expiresAt, nowIso(), id);
}

/** Marca actividad sin extender la caducidad absoluta (para la inactividad). */
export function markSessionSeen(id: string): void {
  db.prepare('UPDATE sessions SET last_seen_at = ? WHERE id = ?').run(nowIso(), id);
}

export function deleteSession(id: string): void {
  db.prepare('DELETE FROM sessions WHERE id = ?').run(id);
}

export function deleteUserSessions(userId: string, exceptSessionId?: string): void {
  if (exceptSessionId) {
    db.prepare('DELETE FROM sessions WHERE user_id = ? AND id <> ?').run(userId, exceptSessionId);
  } else {
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
  }
}

export function deleteExpiredSessions(): number {
  const info = db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(nowIso());
  return Number(info.changes);
}

/** Borra las sesiones sin actividad desde hace más de `hours` horas. */
export function deleteIdleSessions(hours: number): number {
  const limit = new Date(Date.now() - hours * 3600 * 1000).toISOString();
  const info = db
    .prepare('DELETE FROM sessions WHERE last_seen_at IS NOT NULL AND last_seen_at < ?')
    .run(limit);
  return Number(info.changes);
}

/* ------------------------------------------------------------------ */
/* Conversaciones                                                      */
/* ------------------------------------------------------------------ */

const mapConversation = (row: Record<string, unknown>): Conversation => ({
  id: String(row.id),
  title: String(row.title ?? ''),
  model: String(row.model),
  systemPrompt: String(row.system_prompt ?? ''),
  temperature: Number(row.temperature ?? 0.8),
  numCtx: Number(row.num_ctx ?? 8192),
  pinned: Boolean(row.pinned),
  shareToken: row.share_token_hash ? String(row.share_token_hash) : null,
  shareExpiresAt: row.share_expires_at ? String(row.share_expires_at) : null,
  createdAt: String(row.created_at),
  updatedAt: String(row.updated_at),
  preview: row.preview === undefined || row.preview === null ? undefined : String(row.preview),
  messageCount: row.message_count === undefined ? undefined : Number(row.message_count),
});

/** Escapa los comodines de LIKE para buscar el texto literal del usuario. */
const escapeLike = (value: string): string => value.replace(/[\\%_]/g, (char) => `\\${char}`);

export const PREVIEW_CHARS = 200;

export function listConversations(userId: string, search = ''): Conversation[] {
  const term = `%${escapeLike(search.trim())}%`;
  const rows = db
    .prepare(
      `SELECT c.*,
              (SELECT substr(m.content, 1, ${PREVIEW_CHARS}) FROM messages m
                WHERE m.conversation_id = c.id AND m.role = 'user'
                ORDER BY m.seq LIMIT 1) AS preview,
              (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id) AS message_count
         FROM conversations c
        WHERE c.user_id = ?
          AND (? = '%%' OR c.title LIKE ? ESCAPE '\\' OR EXISTS (
                SELECT 1 FROM messages m
                 WHERE m.conversation_id = c.id AND m.content LIKE ? ESCAPE '\\'))
        ORDER BY c.pinned DESC, c.updated_at DESC
        LIMIT 300`
    )
    .all(userId, term, term, term) as Record<string, unknown>[];
  return rows.map(mapConversation);
}

export function getConversation(id: string, userId: string): Conversation | null {
  const row = db.prepare('SELECT * FROM conversations WHERE id = ? AND user_id = ?').get(id, userId) as
    | Record<string, unknown>
    | undefined;
  return row ? mapConversation(row) : null;
}

export function createConversation(input: {
  userId: string;
  model: string;
  systemPrompt?: string;
  temperature?: number;
  numCtx?: number;
}): Conversation {
  const id = uid();
  const now = nowIso();
  db.prepare(
    `INSERT INTO conversations (id, user_id, title, model, system_prompt, temperature, num_ctx, created_at, updated_at)
     VALUES (?, ?, '', ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    input.userId,
    input.model,
    input.systemPrompt ?? '',
    input.temperature ?? 0.8,
    input.numCtx ?? 8192,
    now,
    now
  );
  return getConversation(id, input.userId)!;
}

export function updateConversation(
  id: string,
  userId: string,
  patch: Partial<Pick<Conversation, 'title' | 'model' | 'systemPrompt' | 'temperature' | 'numCtx' | 'pinned'>>
): Conversation | null {
  const fields: string[] = [];
  const values: unknown[] = [];

  if (patch.title !== undefined) {
    fields.push('title = ?');
    values.push(patch.title);
  }
  if (patch.model !== undefined) {
    fields.push('model = ?');
    values.push(patch.model);
  }
  if (patch.systemPrompt !== undefined) {
    fields.push('system_prompt = ?');
    values.push(patch.systemPrompt);
  }
  if (patch.temperature !== undefined) {
    fields.push('temperature = ?');
    values.push(patch.temperature);
  }
  if (patch.numCtx !== undefined) {
    fields.push('num_ctx = ?');
    values.push(patch.numCtx);
  }
  if (patch.pinned !== undefined) {
    fields.push('pinned = ?');
    values.push(patch.pinned ? 1 : 0);
  }

  if (!fields.length) return getConversation(id, userId);

  fields.push('updated_at = ?');
  values.push(nowIso());
  values.push(id, userId);

  db.prepare(`UPDATE conversations SET ${fields.join(', ')} WHERE id = ? AND user_id = ?`).run(
    ...(values as string[])
  );
  return getConversation(id, userId);
}

export function touchConversation(id: string): void {
  db.prepare('UPDATE conversations SET updated_at = ? WHERE id = ?').run(nowIso(), id);
}

export function deleteConversation(id: string, userId: string): boolean {
  const info = db.prepare('DELETE FROM conversations WHERE id = ? AND user_id = ?').run(id, userId);
  return Number(info.changes) > 0;
}

/**
 * Crea, reemplaza o revoca el enlace público. Se guarda solo el hash del
 * token (columna share_token_hash) y su vencimiento; el texto plano sale de
 * la base (share_token queda NULL) y solo se devuelve al crearlo.
 */
export function setConversationShareToken(
  id: string,
  userId: string,
  tokenHash: string | null,
  expiresAt?: string | null
): Conversation | null {
  const info = db
    .prepare(
      'UPDATE conversations SET share_token_hash = ?, share_expires_at = ?, share_token = NULL WHERE id = ? AND user_id = ?'
    )
    .run(tokenHash, expiresAt ?? null, id, userId);
  if (Number(info.changes) === 0) return null;
  return getConversation(id, userId);
}

/**
 * Búsqueda pública por hash del token; no filtra por usuario porque el token
 * es la credencial. Si el enlace venció, se elimina y se devuelve null.
 */
export function getConversationByShareTokenHash(tokenHash: string): Conversation | null {
  if (!tokenHash) return null;
  const row = db.prepare('SELECT * FROM conversations WHERE share_token_hash = ?').get(tokenHash) as
    | Record<string, unknown>
    | undefined;
  if (!row) return null;
  const expiresAt = row.share_expires_at ? String(row.share_expires_at) : null;
  if (expiresAt && new Date(expiresAt).getTime() <= Date.now()) {
    db.prepare(
      'UPDATE conversations SET share_token_hash = NULL, share_expires_at = NULL, share_token = NULL WHERE id = ?'
    ).run(String(row.id));
    return null;
  }
  return mapConversation(row);
}

/* ------------------------------------------------------------------ */
/* Mensajes                                                            */
/* ------------------------------------------------------------------ */

const mapMessage = (row: Record<string, unknown>): Message => ({
  id: String(row.id),
  role: row.role as 'user' | 'assistant',
  content: String(row.content ?? ''),
  thinking: String(row.thinking ?? ''),
  model: row.model === null || row.model === undefined ? null : String(row.model),
  stats: row.stats ? (JSON.parse(String(row.stats)) as Record<string, unknown>) : null,
  stopped: Boolean(row.stopped),
  createdAt: String(row.created_at),
  seq: Number(row.seq),
});

export function listMessages(conversationId: string): Message[] {
  const rows = db
    .prepare('SELECT * FROM messages WHERE conversation_id = ? ORDER BY seq ASC')
    .all(conversationId) as Record<string, unknown>[];
  return rows.map(mapMessage);
}

export function getMessageById(conversationId: string, messageId: string): Message | null {
  const row = db
    .prepare('SELECT * FROM messages WHERE id = ? AND conversation_id = ?')
    .get(messageId, conversationId) as Record<string, unknown> | undefined;
  return row ? mapMessage(row) : null;
}

export function addMessage(input: {
  conversationId: string;
  role: 'user' | 'assistant';
  content: string;
  thinking?: string;
  model?: string | null;
  stats?: Record<string, unknown> | null;
  stopped?: boolean;
}): Message {
  const next = db
    .prepare('SELECT COALESCE(MAX(seq), 0) + 1 AS seq FROM messages WHERE conversation_id = ?')
    .get(input.conversationId) as { seq: number };

  const id = uid();
  db.prepare(
    `INSERT INTO messages (id, conversation_id, role, content, thinking, model, stats, stopped, created_at, seq)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    input.conversationId,
    input.role,
    input.content,
    input.thinking ?? '',
    input.model ?? null,
    input.stats ? JSON.stringify(input.stats) : null,
    input.stopped ? 1 : 0,
    nowIso(),
    next.seq
  );

  touchConversation(input.conversationId);
  return mapMessage(
    db.prepare('SELECT * FROM messages WHERE id = ?').get(id) as Record<string, unknown>
  );
}

/** Elimina la última respuesta del asistente (para "regenerar"). */
export function deleteLastAssistant(conversationId: string): boolean {
  const row = getLastAssistant(conversationId);
  if (!row) return false;
  db.prepare('DELETE FROM messages WHERE id = ?').run(row.id);
  return true;
}

export function getLastAssistant(conversationId: string): Message | null {
  const row = db
    .prepare(
      `SELECT * FROM messages
        WHERE conversation_id = ? AND role = 'assistant'
        ORDER BY seq DESC LIMIT 1`
    )
    .get(conversationId) as Record<string, unknown> | undefined;
  return row ? mapMessage(row) : null;
}

export function hasUserMessages(conversationId: string): boolean {
  const row = db
    .prepare("SELECT COUNT(*) AS n FROM messages WHERE conversation_id = ? AND role = 'user'")
    .get(conversationId) as { n: number };
  return row.n > 0;
}

/* ------------------------------------------------------------------ */
/* Documentos generados                                                */
/* ------------------------------------------------------------------ */

const mapDocument = (row: Record<string, unknown>): DocumentRecord => ({
  id: String(row.id),
  userId: String(row.user_id),
  conversationId: String(row.conversation_id),
  messageId: String(row.message_id),
  kind: row.kind === 'pptx' ? 'pptx' : 'docx',
  filename: String(row.filename),
  bytes: Number(row.bytes),
  createdAt: String(row.created_at),
});

export function addDocument(input: {
  id?: string;
  userId: string;
  conversationId: string;
  messageId: string;
  kind: 'docx' | 'pptx';
  filename: string;
  bytes: number;
}): DocumentRecord {
  const id = input.id ?? uid();
  db.prepare(
    `INSERT INTO documents (id, user_id, conversation_id, message_id, kind, filename, bytes, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    input.userId,
    input.conversationId,
    input.messageId,
    input.kind,
    input.filename,
    input.bytes,
    nowIso()
  );
  return getDocumentById(id)!;
}

export function getDocumentById(id: string): DocumentRecord | null {
  const row = db.prepare('SELECT * FROM documents WHERE id = ?').get(id) as
    | Record<string, unknown>
    | undefined;
  return row ? mapDocument(row) : null;
}

export function getDocumentForUser(id: string, userId: string): DocumentRecord | null {
  const row = db.prepare('SELECT * FROM documents WHERE id = ? AND user_id = ?').get(id, userId) as
    | Record<string, unknown>
    | undefined;
  return row ? mapDocument(row) : null;
}

export function listDocuments(conversationId: string): DocumentRecord[] {
  const rows = db
    .prepare('SELECT * FROM documents WHERE conversation_id = ? ORDER BY created_at ASC')
    .all(conversationId) as Record<string, unknown>[];
  return rows.map(mapDocument);
}

export function listDocumentsForMessage(messageId: string): DocumentRecord[] {
  const rows = db
    .prepare('SELECT * FROM documents WHERE message_id = ? ORDER BY created_at ASC')
    .all(messageId) as Record<string, unknown>[];
  return rows.map(mapDocument);
}

export function deleteDocument(id: string): void {
  db.prepare('DELETE FROM documents WHERE id = ?').run(id);
}

export function listDocumentsForUser(userId: string): DocumentRecord[] {
  const rows = db
    .prepare('SELECT * FROM documents WHERE user_id = ? ORDER BY created_at ASC')
    .all(userId) as Record<string, unknown>[];
  return rows.map(mapDocument);
}

/* ------------------------------------------------------------------ */
/* Archivos subidos por el usuario                                     */
/* ------------------------------------------------------------------ */

const mapAttachment = (row: Record<string, unknown>): AttachmentRecord => ({
  id: String(row.id),
  userId: String(row.user_id),
  conversationId: row.conversation_id ? String(row.conversation_id) : null,
  messageId: row.message_id ? String(row.message_id) : null,
  filename: String(row.filename),
  kind: String(row.kind) as AttachmentKind,
  bytes: Number(row.bytes),
  chars: Number(row.chars),
  truncated: Number(row.truncated) === 1,
  text: String(row.text),
  imageData: row.image_data ? Buffer.from(row.image_data as Uint8Array) : null,
  createdAt: String(row.created_at),
});

export function addAttachment(input: {
  userId: string;
  filename: string;
  kind: AttachmentKind;
  bytes: number;
  chars: number;
  truncated: boolean;
  text: string;
  imageData?: Buffer | null;
}): AttachmentRecord {
  const id = uid();
  db.prepare(
    `INSERT INTO attachments (id, user_id, filename, kind, bytes, chars, truncated, text, image_data, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    input.userId,
    input.filename,
    input.kind,
    input.bytes,
    input.chars,
    input.truncated ? 1 : 0,
    input.text,
    input.imageData ?? null,
    nowIso()
  );
  return getAttachmentById(id)!;
}

export function getAttachmentById(id: string): AttachmentRecord | null {
  const row = db.prepare('SELECT * FROM attachments WHERE id = ?').get(id) as
    | Record<string, unknown>
    | undefined;
  return row ? mapAttachment(row) : null;
}

export function getAttachmentForUser(id: string, userId: string): AttachmentRecord | null {
  const row = db.prepare('SELECT * FROM attachments WHERE id = ? AND user_id = ?').get(id, userId) as
    | Record<string, unknown>
    | undefined;
  return row ? mapAttachment(row) : null;
}

export function listAttachmentsForMessage(messageId: string): AttachmentRecord[] {
  const rows = db
    .prepare('SELECT * FROM attachments WHERE message_id = ? ORDER BY created_at ASC')
    .all(messageId) as Record<string, unknown>[];
  return rows.map(mapAttachment);
}

export function listAttachments(conversationId: string): AttachmentRecord[] {
  const rows = db
    .prepare('SELECT * FROM attachments WHERE conversation_id = ? ORDER BY created_at ASC')
    .all(conversationId) as Record<string, unknown>[];
  return rows.map(mapAttachment);
}

/** Vincula archivos pendientes (sin conversación) al mensaje que los envía. */
export function attachToMessage(input: {
  ids: string[];
  userId: string;
  conversationId: string;
  messageId: string;
}): AttachmentRecord[] {
  const update = db.prepare(
    `UPDATE attachments
        SET conversation_id = ?, message_id = ?
      WHERE id = ? AND user_id = ? AND message_id IS NULL`
  );
  for (const id of input.ids) update.run(input.conversationId, input.messageId, id, input.userId);
  return listAttachmentsForMessage(input.messageId);
}

export function deleteAttachment(id: string, userId: string): boolean {
  const info = db.prepare('DELETE FROM attachments WHERE id = ? AND user_id = ?').run(id, userId);
  return Number(info.changes) > 0;
}

/* ------------------------------------------------------------------ */
/* Modelo de los usuarios comunes (lo fija el administrador)         */
/* ------------------------------------------------------------------ */

const DEFAULT_MODEL_KEY = 'default_model';

export function getDefaultModel(): string | null {
  const row = db.prepare('SELECT value FROM app_settings WHERE key = ?').get(DEFAULT_MODEL_KEY) as { value: string } | undefined;
  return row?.value || null;
}

export function setDefaultModel(model: string): void {
  const now = nowIso();
  db.prepare('INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at').run(DEFAULT_MODEL_KEY, model, now);
}

/** Borra archivos subidos que nunca se enviaron (por ejemplo, al cerrar la pestaña). */
export function pruneUnattachedAttachments(olderThanHours = 24): number {
  const limit = new Date(Date.now() - olderThanHours * 3600 * 1000).toISOString();
  const info = db
    .prepare('DELETE FROM attachments WHERE message_id IS NULL AND created_at < ?')
    .run(limit);
  return Number(info.changes);
}
