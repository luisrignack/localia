import { db, nowIso, uid } from '../db.ts';
import type { Assistant, AssistantDocumentMode, AssistantVisibility } from './types.ts';

/* ------------------------------------------------------------------ */
/* Asistentes reutilizables                                            */
/* ------------------------------------------------------------------ */

const mapAssistant = (row: Record<string, unknown>): Assistant => ({
  id: String(row.id),
  ownerId: row.owner_id ? String(row.owner_id) : null,
  name: String(row.name),
  description: String(row.description ?? ''),
  icon: String(row.icon || 'bot'),
  systemPrompt: String(row.system_prompt ?? ''),
  model: String(row.model),
  temperature: Number(row.temperature ?? 0.8),
  numCtx: Number(row.num_ctx ?? 8192),
  documentMode:
    row.document_mode === 'docx' || row.document_mode === 'pptx'
      ? (row.document_mode as 'docx' | 'pptx')
      : null,
  visibility: row.visibility === 'global' ? 'global' : 'private',
  createdAt: String(row.created_at),
  updatedAt: String(row.updated_at),
});

/**
 * Asistentes visibles para el usuario: los globales y los suyos privados,
 * siempre que el administrador haya activado los asistentes para su cuenta
 * (los administradores lo tienen siempre activado).
 */
export function listAssistants(userId: string): Assistant[] {
  const rows = db
    .prepare(
      `SELECT a.* FROM assistants a
         JOIN users u ON u.id = ?
        WHERE (u.role = 'admin' OR u.assistants_enabled = 1)
          AND (a.visibility = 'global' OR a.owner_id = ?)
        ORDER BY (a.visibility = 'global') DESC, a.name COLLATE NOCASE ASC`,
    )
    .all(userId, userId) as Record<string, unknown>[];
  return rows.map(mapAssistant);
}

export function getAssistant(id: string): Assistant | null {
  const row = db.prepare('SELECT * FROM assistants WHERE id = ?').get(id) as
    Record<string, unknown> | undefined;
  return row ? mapAssistant(row) : null;
}

/** Devuelve el asistente solo si el usuario puede verlo (global o propio) y tiene asistentes activados. */
export function getVisibleAssistant(id: string, userId: string): Assistant | null {
  const row = db
    .prepare(
      `SELECT a.* FROM assistants a
         JOIN users u ON u.id = ?
        WHERE a.id = ?
          AND (u.role = 'admin' OR u.assistants_enabled = 1)
          AND (a.visibility = 'global' OR a.owner_id = ?)`,
    )
    .get(userId, id, userId) as Record<string, unknown> | undefined;
  return row ? mapAssistant(row) : null;
}

export function createAssistant(input: {
  ownerId: string | null;
  name: string;
  description?: string;
  icon?: string;
  systemPrompt: string;
  model: string;
  temperature?: number;
  numCtx?: number;
  documentMode?: AssistantDocumentMode;
  visibility: AssistantVisibility;
}): Assistant {
  const id = uid();
  const now = nowIso();
  db.prepare(
    `INSERT INTO assistants (id, owner_id, name, description, icon, system_prompt,
                             model, temperature, num_ctx, document_mode, visibility,
                             created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    input.ownerId,
    input.name,
    input.description ?? '',
    input.icon ?? 'bot',
    input.systemPrompt,
    input.model,
    input.temperature ?? 0.8,
    input.numCtx ?? 8192,
    input.documentMode ?? null,
    input.visibility,
    now,
    now,
  );
  return getAssistant(id)!;
}

export function updateAssistant(
  id: string,
  patch: Partial<
    Pick<
      Assistant,
      | 'ownerId'
      | 'name'
      | 'description'
      | 'icon'
      | 'systemPrompt'
      | 'model'
      | 'temperature'
      | 'numCtx'
      | 'documentMode'
      | 'visibility'
    >
  >,
): Assistant | null {
  const fields: string[] = [];
  const values: unknown[] = [];

  const set = (column: string, value: unknown, flag = true): void => {
    if (!flag) return;
    fields.push(`${column} = ?`);
    values.push(value);
  };

  set('owner_id', patch.ownerId, patch.ownerId !== undefined);
  set('name', patch.name, patch.name !== undefined);
  set('description', patch.description, patch.description !== undefined);
  set('icon', patch.icon, patch.icon !== undefined);
  set('system_prompt', patch.systemPrompt, patch.systemPrompt !== undefined);
  set('model', patch.model, patch.model !== undefined);
  set('temperature', patch.temperature, patch.temperature !== undefined);
  set('num_ctx', patch.numCtx, patch.numCtx !== undefined);
  set(
    'document_mode',
    patch.documentMode === undefined ? null : patch.documentMode,
    patch.documentMode !== undefined,
  );
  set('visibility', patch.visibility, patch.visibility !== undefined);

  if (!fields.length) return getAssistant(id);

  fields.push('updated_at = ?');
  values.push(nowIso(), id);
  db.prepare(`UPDATE assistants SET ${fields.join(', ')} WHERE id = ?`).run(
    ...(values as Array<string | number | null>),
  );
  return getAssistant(id);
}

export function deleteAssistant(id: string): boolean {
  const info = db.prepare('DELETE FROM assistants WHERE id = ?').run(id);
  return Number(info.changes) > 0;
}
