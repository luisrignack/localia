import { db, nowIso, uid } from '../db.ts';
import type { DocumentRecord } from './types.ts';

/* ------------------------------------------------------------------ */
/* Documentos generados                                                */
/* ------------------------------------------------------------------ */

export const mapDocument = (row: Record<string, unknown>): DocumentRecord => ({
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
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    input.userId,
    input.conversationId,
    input.messageId,
    input.kind,
    input.filename,
    input.bytes,
    nowIso(),
  );
  return getDocumentById(id)!;
}

export function getDocumentById(id: string): DocumentRecord | null {
  const row = db.prepare('SELECT * FROM documents WHERE id = ?').get(id) as
    Record<string, unknown> | undefined;
  return row ? mapDocument(row) : null;
}

export function getDocumentForUser(id: string, userId: string): DocumentRecord | null {
  const row = db.prepare('SELECT * FROM documents WHERE id = ? AND user_id = ?').get(id, userId) as
    Record<string, unknown> | undefined;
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
