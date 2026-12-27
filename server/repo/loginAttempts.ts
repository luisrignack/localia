import { db } from '../db.ts';

/* ------------------------------------------------------------------ */
/* Bloqueo de inicio de sesión tras fallos                            */
/* ------------------------------------------------------------------ */

/**
 * La clave de bloqueo combina usuario (en minúsculas) e IP. Así un atacante
 * remoto no puede dejar bloqueada la cuenta de un usuario legítimo desde
 * otra dirección, aunque sí frena la fuerza bruta desde su propia IP.
 */
export function loginKey(username: string): string {
  return username.trim().toLowerCase();
}

function ipKey(ip: string | undefined): string {
  return (ip ?? '').trim();
}

export function getLoginAttempt(
  username: string,
  ip?: string,
): { fails: number; lockedUntil: string | null } | null {
  const key = loginKey(username);
  const row =
    ip === undefined
      ? (db
          .prepare(
            `SELECT fails, locked_until FROM login_attempts
              WHERE username = ?
              ORDER BY (locked_until IS NULL) ASC, updated_at DESC LIMIT 1`,
          )
          .get(key) as { fails: number; locked_until: string | null } | undefined)
      : (db
          .prepare('SELECT fails, locked_until FROM login_attempts WHERE username = ? AND ip = ?')
          .get(key, ipKey(ip)) as { fails: number; locked_until: string | null } | undefined);
  if (!row) return null;
  return { fails: Number(row.fails), lockedUntil: row.locked_until ?? null };
}

/** ¿Está bloqueado ahora? Devuelve los milisegundos que faltan, o 0 si no. */
export function loginLockRemainingMs(username: string, ip?: string): number {
  const attempt = getLoginAttempt(username, ip);
  if (!attempt?.lockedUntil) return 0;
  const left = new Date(attempt.lockedUntil).getTime() - Date.now();
  return left > 0 ? left : 0;
}

/** Suma un fallo; si llega al máximo, bloquea. Devuelve el estado nuevo. */
export function recordLoginFailure(
  username: string,
  maxFails: number,
  lockMinutes: number,
  ip = '',
): { fails: number; lockedUntil: string | null } {
  const key = loginKey(username);
  const address = ipKey(ip);
  const now = new Date();
  const existing = getLoginAttempt(username, address);
  const stillLocked =
    existing?.lockedUntil && new Date(existing.lockedUntil).getTime() > now.getTime();
  const lockExpired =
    existing?.lockedUntil !== null &&
    existing?.lockedUntil !== undefined &&
    new Date(existing.lockedUntil).getTime() <= now.getTime();
  const fails = stillLocked ? existing!.fails : lockExpired ? 1 : (existing?.fails ?? 0) + 1;
  const lockedUntil = stillLocked
    ? existing!.lockedUntil
    : fails >= maxFails
      ? new Date(now.getTime() + lockMinutes * 60_000).toISOString()
      : null;
  db.prepare(
    `INSERT INTO login_attempts (username, ip, fails, locked_until, updated_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(username, ip) DO UPDATE SET fails = excluded.fails,
       locked_until = excluded.locked_until, updated_at = excluded.updated_at`,
  ).run(key, address, fails, lockedUntil, now.toISOString());
  return { fails, lockedUntil };
}

export function clearLoginFailures(username: string, ip?: string): void {
  if (ip === undefined) {
    db.prepare('DELETE FROM login_attempts WHERE username = ?').run(loginKey(username));
  } else {
    db.prepare('DELETE FROM login_attempts WHERE username = ? AND ip = ?').run(
      loginKey(username),
      ipKey(ip),
    );
  }
}

/** Quita todos los bloqueos de una cuenta (lo hace el administrador). */
export function unlockLogin(username: string): boolean {
  const info = db.prepare('DELETE FROM login_attempts WHERE username = ?').run(loginKey(username));
  return Number(info.changes) > 0;
}

/** Información de bloqueo para mostrar en el panel de administración. */
export function getLoginLockInfo(username: string): {
  lockedUntil: string | null;
  lastLockAt: string | null;
} {
  const nowIso = new Date().toISOString();
  const row = db
    .prepare(
      `SELECT MAX(locked_until) AS locked_until FROM login_attempts
        WHERE username = ? AND locked_until IS NOT NULL AND locked_until > ?`,
    )
    .get(loginKey(username), nowIso) as { locked_until: string | null } | undefined;
  const lockedUntil = row?.locked_until ?? null;
  // Las entradas nuevas guardan el usuario en target_username. Las antiguas
  // solo lo tenían en actor_username, así que se aceptan ambas para no perder
  // el histórico al migrar.
  const auditRow = db
    .prepare(
      `SELECT created_at FROM audit_log
        WHERE event = 'account_locked'
          AND (target_username = ? COLLATE NOCASE
               OR (target_username IS NULL AND actor_username = ? COLLATE NOCASE))
        ORDER BY created_at DESC LIMIT 1`,
    )
    .get(username, username) as { created_at: string } | undefined;
  return { lockedUntil, lastLockAt: auditRow?.created_at ?? null };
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
