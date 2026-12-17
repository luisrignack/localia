import type { PublicUser, UserRow } from './types.ts';

export const toPublicUser = (row: UserRow): PublicUser => ({
  id: row.id,
  username: row.username,
  displayName: row.display_name || row.username,
  role: row.role,
  source: row.source === 'ldap' ? 'ldap' : 'local',
  email: row.email ?? null,
  disabled: Boolean(row.disabled_at),
  createdAt: row.created_at,
  lastLoginAt: row.last_login_at,
  lockedUntil: null,
  lastLockAt: null,
  mfaEnabled: Boolean(row.totp_secret),
  assistantsEnabled: row.role === 'admin' || Boolean(row.assistants_enabled),
});
