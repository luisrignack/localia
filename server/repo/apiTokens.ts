import { db, nowIso, uid } from '../db.ts';
import { toPublicUser } from './mappers.ts';
import {
  API_TOKEN_SCOPES,
  type ApiToken,
  type ApiTokenLookup,
  type ApiTokenScope,
  type PublicUser,
  type UserRow,
} from './types.ts';

export const API_TOKEN_DEFAULT_SCOPES: ApiTokenScope[] = ['chat', 'models'];
export const API_TOKEN_DEFAULT_DAYS = 90;

interface ApiTokenRow {
  id: string;
  name: string;
  scopes: string | null;
  created_at: string;
  expires_at: string | null;
  last_used_at: string | null;
  last_used_ip: string | null;
}

function parseScopes(raw: string | null | undefined): ApiTokenScope[] {
  if (!raw) return [...API_TOKEN_DEFAULT_SCOPES];
  const found = raw
    .split(',')
    .map((item) => item.trim())
    .filter((item): item is ApiTokenScope =>
      (API_TOKEN_SCOPES as readonly string[]).includes(item),
    );
  return found.length ? [...new Set(found)] : [...API_TOKEN_DEFAULT_SCOPES];
}

function mapToken(row: ApiTokenRow): ApiToken {
  return {
    id: row.id,
    name: row.name,
    scopes: parseScopes(row.scopes),
    createdAt: row.created_at,
    expiresAt: row.expires_at ?? row.created_at,
    lastUsedAt: row.last_used_at,
    lastUsedIp: row.last_used_ip,
  };
}

export function listApiTokens(userId: string): ApiToken[] {
  const rows = db
    .prepare(
      `SELECT id, name, scopes, created_at, expires_at, last_used_at, last_used_ip
         FROM api_tokens WHERE user_id = ? ORDER BY created_at DESC`,
    )
    .all(userId) as unknown as ApiTokenRow[];
  return rows.map(mapToken);
}

export function getApiTokenForUser(id: string, userId: string): ApiToken | null {
  const row = db
    .prepare(
      `SELECT id, name, scopes, created_at, expires_at, last_used_at, last_used_ip
         FROM api_tokens WHERE id = ? AND user_id = ?`,
    )
    .get(id, userId) as unknown as ApiTokenRow | undefined;
  return row ? mapToken(row) : null;
}

export function createApiToken(
  userId: string,
  name: string,
  tokenHash: string,
  options?: { scopes?: ApiTokenScope[]; expiresAt?: string },
): ApiToken {
  const id = uid();
  const createdAt = nowIso();
  const scopes =
    options?.scopes && options.scopes.length ? options.scopes : [...API_TOKEN_DEFAULT_SCOPES];
  const expiresAt =
    options?.expiresAt ?? new Date(Date.now() + API_TOKEN_DEFAULT_DAYS * 86_400_000).toISOString();
  db.prepare(
    `INSERT INTO api_tokens (id, user_id, name, token_hash, scopes, expires_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(id, userId, name, tokenHash, scopes.join(','), expiresAt, createdAt);
  return {
    id,
    name,
    scopes,
    createdAt,
    expiresAt,
    lastUsedAt: null,
    lastUsedIp: null,
  };
}

export function rotateApiToken(
  id: string,
  userId: string,
  tokenHash: string,
  expiresAt: string,
): ApiToken | null {
  const info = db
    .prepare(
      `UPDATE api_tokens
          SET token_hash = ?, expires_at = ?, last_used_at = NULL, last_used_ip = NULL
        WHERE id = ? AND user_id = ?`,
    )
    .run(tokenHash, expiresAt, id, userId);
  if (!Number(info.changes)) return null;
  return getApiTokenForUser(id, userId);
}

export function deleteApiToken(id: string, userId: string): boolean {
  const info = db.prepare('DELETE FROM api_tokens WHERE id = ? AND user_id = ?').run(id, userId);
  return Number(info.changes) > 0;
}

export function findApiTokenUser(tokenHash: string): ApiTokenLookup {
  const row = db
    .prepare(
      `SELECT t.id AS token_id, t.scopes AS token_scopes, t.expires_at AS token_expires_at,
              u.*
         FROM api_tokens t JOIN users u ON u.id = t.user_id
        WHERE t.token_hash = ?`,
    )
    .get(tokenHash) as
    | (UserRow & {
        token_id: string;
        token_scopes: string | null;
        token_expires_at: string | null;
      })
    | undefined;
  if (!row || row.disabled_at) return { ok: false, reason: 'invalid' };
  if (!row.token_expires_at || new Date(row.token_expires_at).getTime() <= Date.now()) {
    return { ok: false, reason: 'expired' };
  }
  const user: PublicUser = toPublicUser(row);
  return {
    ok: true,
    tokenId: row.token_id,
    user,
    scopes: parseScopes(row.token_scopes),
    expiresAt: row.token_expires_at,
  };
}

export function touchApiToken(id: string, ip?: string | null): void {
  db.prepare('UPDATE api_tokens SET last_used_at = ?, last_used_ip = ? WHERE id = ?').run(
    nowIso(),
    ip ?? null,
    id,
  );
}
