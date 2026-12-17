import { db } from '../db.ts';

/* ------------------------------------------------------------------ */
/* Bloqueo de inicio de sesión tras fallos                            */
/* ------------------------------------------------------------------ */

export function loginKey(username: string): string {
  return username.trim().toLowerCase();
}

export function getLoginAttempt(
  username: string,
): { fails: number; lockedUntil: string | null } | null {
  const row = db
    .prepare('SELECT fails, locked_until FROM login_attempts WHERE username = ?')
    .get(loginKey(username)) as { fails: number; locked_until: string | null } | undefined;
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
  lockMinutes: number,
): { fails: number; lockedUntil: string | null } {
  const key = loginKey(username);
  const now = new Date();
  const existing = getLoginAttempt(username);
  const stillLocked =
    existing?.lockedUntil && new Date(existing.lockedUntil).getTime() > now.getTime();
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
       locked_until = excluded.locked_until, updated_at = excluded.updated_at`,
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
export function getLoginLockInfo(username: string): {
  lockedUntil: string | null;
  lastLockAt: string | null;
} {
  const attempt = getLoginAttempt(username);
  const now = Date.now();
  const lockedUntil =
    attempt?.lockedUntil && new Date(attempt.lockedUntil).getTime() > now
      ? attempt.lockedUntil
      : null;
  // Las entradas nuevas guardan el usuario en target_username. Las antiguas
  // solo lo tenían en actor_username, así que se aceptan ambas para no perder
  // el histórico al migrar.
  const row = db
    .prepare(
      `SELECT created_at FROM audit_log
        WHERE event = 'account_locked'
          AND (target_username = ? COLLATE NOCASE
               OR (target_username IS NULL AND actor_username = ? COLLATE NOCASE))
        ORDER BY created_at DESC LIMIT 1`,
    )
    .get(username, username) as { created_at: string } | undefined;
  return { lockedUntil, lastLockAt: row?.created_at ?? null };
}

/** Poda los intentos de login antiguos que ya no afectan a ningún bloqueo. */
export function pruneLoginAttempts(olderThanDays: number): number {
  const limit = new Date(Date.now() - olderThanDays * 86_400_000).toISOString();
  const info = db
    .prepare(
      `DELETE FROM login_attempts
        WHERE updated_at < ?
          AND (locked_until IS NULL OR locked_until < ?)`,
    )
    .run(limit, new Date().toISOString());
  return Number(info.changes);
}
