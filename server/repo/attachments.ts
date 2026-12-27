import { db, nowIso, tx, uid } from '../db.ts';
import type { AttachmentKind, AttachmentRecord } from './types.ts';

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
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
    nowIso(),
  );
  return getAttachmentById(id)!;
}

/**
 * Comprueba la cuota e inserta el adjunto dentro de una única transacción
 * IMMEDIATE. La extracción del texto puede tardar y ejecutarse en paralelo con
 * otras subidas; esta comprobación final evita que dos peticiones simultáneas
 * superen el límite.
 */
export function addAttachmentWithinQuota(
  input: Parameters<typeof addAttachment>[0],
  quotaBytes: number,
): { attachment: AttachmentRecord | null; usedBytes: number } {
  return tx(() => {
    const used = getUserStorageBytes(input.userId);
    if (used + input.bytes > quotaBytes) {
      return { attachment: null, usedBytes: used };
    }
    return { attachment: addAttachment(input), usedBytes: used + input.bytes };
  });
}

/** Bytes totales de adjuntos que tiene subidos un usuario. */
export function getUserStorageBytes(userId: string): number {
  const row = db
    .prepare('SELECT COALESCE(SUM(bytes), 0) AS total FROM attachments WHERE user_id = ?')
    .get(userId) as { total: number } | undefined;
  return Number(row?.total ?? 0);
}

export function getAttachmentById(id: string): AttachmentRecord | null {
  const row = db.prepare('SELECT * FROM attachments WHERE id = ?').get(id) as
    Record<string, unknown> | undefined;
  return row ? mapAttachment(row) : null;
}

export function getAttachmentForUser(id: string, userId: string): AttachmentRecord | null {
  const row = db
    .prepare('SELECT * FROM attachments WHERE id = ? AND user_id = ?')
    .get(id, userId) as Record<string, unknown> | undefined;
  return row ? mapAttachment(row) : null;
}

/** Un adjunto solo si pertenece a la conversación indicada (enlaces públicos). */
export function getAttachmentForConversation(
  id: string,
  conversationId: string,
): AttachmentRecord | null {
  const row = db
    .prepare('SELECT * FROM attachments WHERE id = ? AND conversation_id = ?')
    .get(id, conversationId) as Record<string, unknown> | undefined;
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
      WHERE id = ? AND user_id = ? AND message_id IS NULL`,
  );
  for (const id of input.ids) update.run(input.conversationId, input.messageId, id, input.userId);
  return listAttachmentsForMessage(input.messageId);
}

export function deleteAttachment(id: string, userId: string): boolean {
  const info = db.prepare('DELETE FROM attachments WHERE id = ? AND user_id = ?').run(id, userId);
  return Number(info.changes) > 0;
}

/** Borra archivos subidos que nunca se enviaron (por ejemplo, al cerrar la pestaña). */
export function pruneUnattachedAttachments(olderThanHours = 24): number {
  const limit = new Date(Date.now() - olderThanHours * 3600 * 1000).toISOString();
  const info = db
    .prepare('DELETE FROM attachments WHERE message_id IS NULL AND created_at < ?')
    .run(limit);
  return Number(info.changes);
}
