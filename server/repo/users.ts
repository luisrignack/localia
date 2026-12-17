import { db, nowIso, uid } from '../db.ts';
import { toPublicUser } from './mappers.ts';
import { getLoginLockInfo } from './loginAttempts.ts';
import { deleteUserSessions } from './sessions.ts';
import type { AuthSource, PublicUser, Role, UserRow } from './types.ts';

/* ------------------------------------------------------------------ */
/* Usuarios                                                            */
/* ------------------------------------------------------------------ */

export function countUsers(): number {
  const row = db.prepare('SELECT COUNT(*) AS n FROM users').get() as { n: number };
  return row.n;
}

export function countAdmins(): number {
  const row = db
    .prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'admin' AND disabled_at IS NULL")
    .get() as { n: number };
  return row.n;
}

export function createUser(input: {
  username: string;
  displayName?: string;
  passwordHash: string;
  role?: Role;
  source?: AuthSource;
  email?: string | null;
}): PublicUser {
  const id = uid();
  db.prepare(
    `INSERT INTO users (id, username, display_name, password_hash, role, source, email, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    input.username,
    input.displayName ?? input.username,
    input.passwordHash,
    input.role ?? 'user',
    input.source ?? 'local',
    input.email ?? null,
    nowIso(),
  );
  return getUserById(id)!;
}

/**
 * Alta o actualización de una cuenta LDAP tras un bind correcto. El rol se
 * conserva: si un administrador ya la ascendió, sigue siendo administradora.
 */
export function upsertLdapUser(input: {
  username: string;
  displayName: string;
  email: string | null;
}): PublicUser {
  const existing = findUserByUsername(input.username);
  if (!existing) {
    return createUser({
      username: input.username,
      displayName: input.displayName,
      passwordHash: '',
      role: 'user',
      source: 'ldap',
      email: input.email,
    });
  }

  db.prepare('UPDATE users SET display_name = ?, email = ? WHERE id = ?').run(
    input.displayName,
    input.email,
    existing.id,
  );
  return getUserById(existing.id)!;
}

export function getUserById(id: string): PublicUser | null {
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as UserRow | undefined;
  if (!row) return null;
  const user = toPublicUser(row);
  const lock = getLoginLockInfo(row.username);
  user.lockedUntil = lock.lockedUntil;
  user.lastLockAt = lock.lastLockAt;
  return user;
}

export function findUserByUsername(username: string): UserRow | null {
  return (
    (db.prepare('SELECT * FROM users WHERE username = ? COLLATE NOCASE').get(username) as
      UserRow | undefined) ?? null
  );
}

export function listUsers(): PublicUser[] {
  const rows = db
    .prepare('SELECT * FROM users ORDER BY created_at ASC')
    .all() as unknown as UserRow[];
  return rows.map((row) => {
    const user = toPublicUser(row);
    const lock = getLoginLockInfo(row.username);
    user.lockedUntil = lock.lockedUntil;
    user.lastLockAt = lock.lastLockAt;
    return user;
  });
}

export function touchLogin(id: string): void {
  db.prepare('UPDATE users SET last_login_at = ? WHERE id = ?').run(nowIso(), id);
}

export function setPassword(id: string, passwordHash: string): void {
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(passwordHash, id);
}

export function setRole(id: string, role: Role): void {
  db.prepare('UPDATE users SET role = ? WHERE id = ?').run(role, id);
  // Un cambio de rol obliga a reautenticarse: si pasa a administrador deberá
  // completar el enrolamiento MFA y las sesiones anteriores dejan de valer.
  deleteUserSessions(id);
}

export function deleteUser(id: string): void {
  db.prepare('DELETE FROM users WHERE id = ?').run(id);
}

/** Activa o desactiva una cuenta. Al desactivar se cierran sus sesiones. */
export function setUserDisabled(id: string, disabled: boolean): PublicUser | null {
  db.prepare('UPDATE users SET disabled_at = ? WHERE id = ?').run(disabled ? nowIso() : null, id);
  if (disabled) deleteUserSessions(id);
  return getUserById(id);
}

/** Activa o desactiva los asistentes para un usuario común. */
export function setUserAssistants(id: string, enabled: boolean): PublicUser | null {
  db.prepare('UPDATE users SET assistants_enabled = ? WHERE id = ?').run(enabled ? 1 : 0, id);
  return getUserById(id);
}

export function setTotpSecret(id: string, secret: string): void {
  db.prepare('UPDATE users SET totp_secret = ?, totp_enabled_at = ? WHERE id = ?').run(
    secret,
    nowIso(),
    id,
  );
}

export function clearTotpSecret(id: string): void {
  db.prepare('UPDATE users SET totp_secret = NULL, totp_enabled_at = NULL WHERE id = ?').run(id);
  deleteUserSessions(id);
}

export function getTotpSecretById(id: string): string | null {
  const row = db.prepare('SELECT totp_secret FROM users WHERE id = ?').get(id) as
    { totp_secret: string | null } | undefined;
  return row?.totp_secret ?? null;
}
