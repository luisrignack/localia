import { db, nowIso, uid } from '../db.ts';
import type { AuditEntry, AuditEvent } from './types.ts';

/* ------------------------------------------------------------------ */
/* Registro de hechos de seguridad (auditoría)                        */
/* ------------------------------------------------------------------ */

const mapAudit = (row: Record<string, unknown>): AuditEntry => ({
  id: String(row.id),
  createdAt: String(row.created_at),
  actorUserId: row.actor_user_id ? String(row.actor_user_id) : null,
  actorUsername: String(row.actor_username ?? '') || null,
  event: String(row.event) as AuditEvent,
  targetUserId: row.target_user_id ? String(row.target_user_id) : null,
  targetUsername: String(row.target_username ?? '') || null,
  ip: row.ip ? String(row.ip) : null,
  userAgent: row.user_agent ? String(row.user_agent) : null,
  detail: row.detail ? String(row.detail) : null,
});

/** Guarda un hecho de seguridad. Nunca recibe contraseñas ni tokens. */
export function audit(input: {
  event: AuditEvent;
  actorUserId?: string | null;
  actorUsername?: string | null;
  targetUserId?: string | null;
  targetUsername?: string | null;
  ip?: string | null;
  userAgent?: string | null;
  detail?: string | null;
}): void {
  try {
    db.prepare(
      `INSERT INTO audit_log (id, created_at, actor_user_id, actor_username, event,
                              target_user_id, target_username, ip, user_agent, detail)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      uid(),
      nowIso(),
      input.actorUserId ?? null,
      (input.actorUsername ?? '').slice(0, 120) || null,
      input.event,
      input.targetUserId ?? null,
      (input.targetUsername ?? '').slice(0, 120) || null,
      input.ip ?? null,
      (input.userAgent ?? '').slice(0, 300) || null,
      (input.detail ?? '').slice(0, 400) || null,
    );
  } catch (err) {
    console.error('No se pudo guardar el registro de auditoría:', err);
  }
}

export function listAudit(limit = 300): AuditEntry[] {
  const safeLimit = Math.max(1, Math.min(1000, Math.floor(limit) || 300));
  const rows = db
    .prepare('SELECT * FROM audit_log ORDER BY created_at DESC LIMIT ?')
    .all(safeLimit) as Record<string, unknown>[];
  return rows.map(mapAudit);
}

/** Poda el registro de auditoría conservando los últimos `olderThanDays` días. */
export function pruneAudit(olderThanDays: number): number {
  const limit = new Date(Date.now() - olderThanDays * 86_400_000).toISOString();
  const info = db.prepare('DELETE FROM audit_log WHERE created_at < ?').run(limit);
  return Number(info.changes);
}
