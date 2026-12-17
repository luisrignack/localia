import { db, nowIso, tx, uid } from '../db.ts';
import { mapDocument } from './documents.ts';
import type { Conversation, DocumentRecord, Message } from './types.ts';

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
  assistantId: row.assistant_id ? String(row.assistant_id) : null,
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
        LIMIT 300`,
    )
    .all(userId, term, term, term) as Record<string, unknown>[];
  return rows.map(mapConversation);
}

export function getConversation(id: string, userId: string): Conversation | null {
  const row = db
    .prepare('SELECT * FROM conversations WHERE id = ? AND user_id = ?')
    .get(id, userId) as Record<string, unknown> | undefined;
  return row ? mapConversation(row) : null;
}

export function createConversation(input: {
  userId: string;
  model: string;
  systemPrompt?: string;
  temperature?: number;
  numCtx?: number;
  assistantId?: string | null;
}): Conversation {
  const id = uid();
  const now = nowIso();
  db.prepare(
    `INSERT INTO conversations (id, user_id, title, model, system_prompt, temperature, num_ctx, assistant_id, created_at, updated_at)
     VALUES (?, ?, '', ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    input.userId,
    input.model,
    input.systemPrompt ?? '',
    input.temperature ?? 0.8,
    input.numCtx ?? 8192,
    input.assistantId ?? null,
    now,
    now,
  );
  return getConversation(id, input.userId)!;
}

export function updateConversation(
  id: string,
  userId: string,
  patch: Partial<
    Pick<Conversation, 'title' | 'model' | 'systemPrompt' | 'temperature' | 'numCtx' | 'pinned'>
  >,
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
    ...(values as string[]),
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
  expiresAt?: string | null,
): Conversation | null {
  const info = db
    .prepare(
      'UPDATE conversations SET share_token_hash = ?, share_expires_at = ?, share_token = NULL WHERE id = ? AND user_id = ?',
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
  const row = db
    .prepare('SELECT * FROM conversations WHERE share_token_hash = ?')
    .get(tokenHash) as Record<string, unknown> | undefined;
  if (!row) return null;
  const expiresAt = row.share_expires_at ? String(row.share_expires_at) : null;
  if (expiresAt && new Date(expiresAt).getTime() <= Date.now()) {
    db.prepare(
      'UPDATE conversations SET share_token_hash = NULL, share_expires_at = NULL, share_token = NULL WHERE id = ?',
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
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
    next.seq,
  );

  touchConversation(input.conversationId);
  return mapMessage(
    db.prepare('SELECT * FROM messages WHERE id = ?').get(id) as Record<string, unknown>,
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
        ORDER BY seq DESC LIMIT 1`,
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

/** Quita los enlaces públicos vencidos; el acceso ya los rechaza igualmente. */
export function pruneExpiredShares(): number {
  const info = db
    .prepare(
      `UPDATE conversations
          SET share_token_hash = NULL, share_expires_at = NULL, share_token = NULL
        WHERE share_expires_at IS NOT NULL AND share_expires_at <= ?`,
    )
    .run(new Date().toISOString());
  return Number(info.changes);
}

/**
 * Edita el contenido de un mensaje del usuario y elimina los turnos
 * posteriores (la rama antigua). Devuelve los documentos asociados a los
 * mensajes borrados para que la ruta elimine también sus archivos.
 */
export function editUserMessage(
  conversationId: string,
  messageId: string,
  content: string,
): { message: Message; deletedMessageIds: string[]; removedDocuments: DocumentRecord[] } | null {
  return tx(() => {
    const row = db
      .prepare('SELECT id, role, seq FROM messages WHERE id = ? AND conversation_id = ?')
      .get(messageId, conversationId) as { id: string; role: string; seq: number } | undefined;
    if (!row || row.role !== 'user') return null;

    const deleted = db
      .prepare('SELECT id FROM messages WHERE conversation_id = ? AND seq > ?')
      .all(conversationId, row.seq) as Array<{ id: string }>;
    const removedDocuments = db
      .prepare(
        `SELECT d.* FROM documents d
           JOIN messages m ON m.id = d.message_id
          WHERE m.conversation_id = ? AND m.seq > ?`,
      )
      .all(conversationId, row.seq) as Array<Record<string, unknown>>;

    db.prepare('DELETE FROM messages WHERE conversation_id = ? AND seq > ?').run(
      conversationId,
      row.seq,
    );
    db.prepare('UPDATE messages SET content = ? WHERE id = ?').run(content, messageId);
    touchConversation(conversationId);
    const updated = db.prepare('SELECT * FROM messages WHERE id = ?').get(messageId) as Record<
      string,
      unknown
    >;

    return {
      message: mapMessage(updated),
      deletedMessageIds: deleted.map((item) => item.id),
      removedDocuments: removedDocuments.map(mapDocument),
    };
  });
}
