import { chmodSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { config } from '../config.ts';
import * as store from '../store.ts';
import { safeFilename, type DocumentKind } from './kind.ts';

const documentsDir = join(config.dataDir, 'documents');
mkdirSync(documentsDir, { recursive: true, mode: 0o700 });
try {
  chmodSync(documentsDir, 0o700);
} catch {
  /* sistemas de archivos sin permisos POSIX */
}

export interface ClientDocument {
  id: string;
  kind: DocumentKind;
  filename: string;
  bytes: number;
  createdAt: string;
  messageId: string;
  url: string;
}

export function toClientDocument(row: store.DocumentRecord): ClientDocument {
  return {
    id: row.id,
    kind: row.kind,
    filename: row.filename,
    bytes: row.bytes,
    createdAt: row.createdAt,
    messageId: row.messageId,
    url: `/api/documents/${row.id}`,
  };
}

export function documentPath(id: string, kind: DocumentKind): string {
  return join(documentsDir, `${id}.${kind}`);
}

export function saveDocument(input: {
  userId: string;
  conversationId: string;
  messageId: string;
  kind: DocumentKind;
  buffer: Buffer;
  title: string;
}): ClientDocument {
  const id = randomUUID();
  const filename = safeFilename(input.title, input.kind);
  const file = documentPath(id, input.kind);

  writeFileSync(file, input.buffer, { mode: 0o600 });

  try {
    const record = store.addDocument({
      id,
      userId: input.userId,
      conversationId: input.conversationId,
      messageId: input.messageId,
      kind: input.kind,
      filename,
      bytes: input.buffer.length,
    });
    return toClientDocument(record);
  } catch (err) {
    try {
      unlinkSync(file);
    } catch {
      /* el archivo ya no existe */
    }
    throw err;
  }
}

export function readDocumentFile(id: string, kind: DocumentKind): Buffer | null {
  try {
    return readFileSync(documentPath(id, kind));
  } catch {
    return null;
  }
}

export function removeDocumentFiles(docs: Array<Pick<store.DocumentRecord, 'id' | 'kind'>>): void {
  for (const doc of docs) {
    try {
      unlinkSync(documentPath(doc.id, doc.kind));
    } catch {
      /* el archivo ya no existe */
    }
  }
}
