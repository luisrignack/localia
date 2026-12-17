import { db, nowIso } from '../db.ts';
import { toPublicUser } from './mappers.ts';
import type { PublicUser, UserRow } from './types.ts';

/* ------------------------------------------------------------------ */
/* Sesiones                                                            */
/* ------------------------------------------------------------------ */

export function insertSession(
  id: string,
  userId: string,
  createdAt: string,
  expiresAt: string,
  ip: string | null,
  userAgent: string | null,
): void {
  db.prepare(
    'INSERT INTO sessions (id, user_id, created_at, expires_at, last_seen_at, ip, user_agent) VALUES (?, ?, ?, ?, ?, ?, ?)',
  ).run(id, userId, createdAt, expiresAt, createdAt, ip, userAgent);
}

export function getSession(id: string): {
  sessionId: string;
  createdAt: string;
  expiresAt: string;
  lastSeenAt: string | null;
  user: PublicUser;
} | null {
  const row = db
    .prepare(
      `SELECT s.id AS sid, s.created_at AS screated, s.expires_at AS sexp, s.last_seen_at AS slast, u.*
         FROM sessions s JOIN users u ON u.id = s.user_id
        WHERE s.id = ?`,
    )
    .get(id) as
    (UserRow & { sid: string; screated: string; sexp: string; slast: string | null }) | undefined;

  if (!row) return null;
  return {
    sessionId: row.sid,
    createdAt: row.screated,
    expiresAt: row.sexp,
    lastSeenAt: row.slast ?? null,
    user: toPublicUser(row),
  };
}

export function touchSession(id: string, expiresAt: string): void {
  db.prepare('UPDATE sessions SET expires_at = ?, last_seen_at = ? WHERE id = ?').run(
    expiresAt,
    nowIso(),
    id,
  );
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
