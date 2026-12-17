import { db, nowIso } from '../db.ts';
import type { MfaChallenge } from './types.ts';

/* ------------------------------------------------------------------ */
/* Desafíos MFA (TOTP)                                                  */
/* ------------------------------------------------------------------ */

export function createMfaChallenge(input: {
  id: string;
  userId: string;
  purpose: 'verify' | 'enroll';
  secret: string | null;
  expiresAt: string;
}): void {
  db.prepare('DELETE FROM mfa_challenges WHERE user_id = ?').run(input.userId);
  db.prepare(
    `INSERT INTO mfa_challenges (id, user_id, purpose, secret, attempts, created_at, expires_at)
     VALUES (?, ?, ?, ?, 0, ?, ?)`,
  ).run(input.id, input.userId, input.purpose, input.secret, nowIso(), input.expiresAt);
}

export function getMfaChallenge(id: string): MfaChallenge | null {
  const row = db.prepare('SELECT * FROM mfa_challenges WHERE id = ?').get(id) as
    Record<string, unknown> | undefined;
  if (!row) return null;
  return {
    id: String(row.id),
    userId: String(row.user_id),
    purpose: row.purpose === 'enroll' ? 'enroll' : 'verify',
    secret: row.secret ? String(row.secret) : null,
    attempts: Number(row.attempts ?? 0),
    createdAt: String(row.created_at),
    expiresAt: String(row.expires_at),
  };
}

export function incrementMfaChallengeAttempts(id: string): number {
  const info = db.prepare('UPDATE mfa_challenges SET attempts = attempts + 1 WHERE id = ?').run(id);
  if (!info.changes) return 0;
  const row = db.prepare('SELECT attempts FROM mfa_challenges WHERE id = ?').get(id) as
    { attempts: number } | undefined;
  return Number(row?.attempts ?? 0);
}

export function deleteMfaChallenge(id: string): void {
  db.prepare('DELETE FROM mfa_challenges WHERE id = ?').run(id);
}

export function deleteMfaChallengesForUser(userId: string): void {
  db.prepare('DELETE FROM mfa_challenges WHERE user_id = ?').run(userId);
}

export function pruneExpiredMfaChallenges(): number {
  const info = db.prepare('DELETE FROM mfa_challenges WHERE expires_at <= ?').run(nowIso());
  return Number(info.changes);
}
