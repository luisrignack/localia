import { db, nowIso, uid } from '../db.ts';
import { toPublicUser } from './mappers.ts';
import type { ApiToken, PublicUser, UserRow } from './types.ts';

export function listApiTokens(userId: string): ApiToken[] {
  const rows = db
    .prepare(
      'SELECT id, name, created_at, last_used_at FROM api_tokens WHERE user_id = ? ORDER BY created_at DESC',
    )
    .all(userId) as Array<{
    id: string;
    name: string;
    created_at: string;
    last_used_at: string | null;
  }>;
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    createdAt: row.created_at,
    lastUsedAt: row.last_used_at,
  }));
}

export function createApiToken(userId: string, name: string, tokenHash: string): ApiToken {
  const id = uid();
  const createdAt = nowIso();
  db.prepare(
    'INSERT INTO api_tokens (id, user_id, name, token_hash, created_at) VALUES (?, ?, ?, ?, ?)',
  ).run(id, userId, name, tokenHash, createdAt);
  return { id, name, createdAt, lastUsedAt: null };
}

export function deleteApiToken(id: string, userId: string): boolean {
  const info = db.prepare('DELETE FROM api_tokens WHERE id = ? AND user_id = ?').run(id, userId);
  return Number(info.changes) > 0;
}

export function findApiTokenUser(tokenHash: string): { tokenId: string; user: PublicUser } | null {
  const row = db
    .prepare(
      'SELECT t.id AS token_id, u.* FROM api_tokens t JOIN users u ON u.id = t.user_id WHERE t.token_hash = ?',
    )
    .get(tokenHash) as (UserRow & { token_id: string }) | undefined;
  if (!row || row.disabled_at) return null;
  return { tokenId: row.token_id, user: toPublicUser(row) };
}

export function touchApiToken(id: string): void {
  db.prepare('UPDATE api_tokens SET last_used_at = ? WHERE id = ?').run(nowIso(), id);
}
