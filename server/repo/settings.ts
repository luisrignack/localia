import { db, nowIso } from '../db.ts';

/* ------------------------------------------------------------------ */
/* Modelo de los usuarios comunes (lo fija el administrador)         */
/* ------------------------------------------------------------------ */

const DEFAULT_MODEL_KEY = 'default_model';

export const ASSISTANT_LAYOUTS = [
  'sidebar',
  'rail',
  'welcome',
  'dock',
  'command',
  'panel',
  'strip',
] as const;

export type AssistantLayout = (typeof ASSISTANT_LAYOUTS)[number];

const ASSISTANT_LAYOUT_KEY = 'assistant_layout';

function isAssistantLayout(value: string | null | undefined): value is AssistantLayout {
  return Boolean(value) && (ASSISTANT_LAYOUTS as readonly string[]).includes(value as string);
}

export function getDefaultModel(): string | null {
  const row = db.prepare('SELECT value FROM app_settings WHERE key = ?').get(DEFAULT_MODEL_KEY) as
    { value: string } | undefined;
  return row?.value || null;
}

export function setDefaultModel(model: string): void {
  const now = nowIso();
  db.prepare(
    'INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at',
  ).run(DEFAULT_MODEL_KEY, model, now);
}

/** Estilo compartido con el que se muestran los asistentes en la interfaz. */
export function getAssistantLayout(): AssistantLayout {
  const row = db
    .prepare('SELECT value FROM app_settings WHERE key = ?')
    .get(ASSISTANT_LAYOUT_KEY) as { value: string } | undefined;
  return isAssistantLayout(row?.value) ? row!.value : 'sidebar';
}

export function setAssistantLayout(layout: AssistantLayout): void {
  const now = nowIso();
  db.prepare(
    'INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at',
  ).run(ASSISTANT_LAYOUT_KEY, layout, now);
}

/* ------------------------------------------------------------------ */
/* Doble factor (TOTP) obligatorio para administradores                */
/* ------------------------------------------------------------------ */

const ADMIN_MFA_KEY = 'admin_mfa_required';

/**
 * Activado por defecto para administradores. Solo se desactiva si un
 * administrador guarda explícitamente el valor '0' en la configuración.
 */
export function getAdminMfaRequired(): boolean {
  const row = db.prepare('SELECT value FROM app_settings WHERE key = ?').get(ADMIN_MFA_KEY) as
    { value: string } | undefined;
  return row?.value !== '0';
}

export function setAdminMfaRequired(required: boolean): void {
  const now = nowIso();
  db.prepare(
    'INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at',
  ).run(ADMIN_MFA_KEY, required ? '1' : '0', now);
}
