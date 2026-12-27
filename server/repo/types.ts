export type Role = 'admin' | 'user';
export type AuthSource = 'local' | 'ldap';

export interface UserRow {
  id: string;
  username: string;
  display_name: string;
  password_hash: string;
  role: Role;
  source: AuthSource;
  email: string | null;
  disabled_at?: string | null;
  created_at: string;
  last_login_at: string | null;
  totp_secret?: string | null;
  totp_enabled_at?: string | null;
  assistants_enabled?: number | null;
}

export interface PublicUser {
  id: string;
  username: string;
  displayName: string;
  role: Role;
  source: AuthSource;
  email: string | null;
  disabled: boolean;
  createdAt: string;
  lastLoginAt: string | null;
  /** Si la cuenta está bloqueada por fallos, fecha/hora en que termina el bloqueo. */
  lockedUntil: string | null;
  /** Última vez que se bloqueó la cuenta por fallos (registro de seguridad). */
  lastLockAt: string | null;
  /** TOTP activado (obligatorio para administradores al iniciar sesión). */
  mfaEnabled: boolean;
  /** Los administradores siempre lo tienen activado; los comunes, solo si se les asigna. */
  assistantsEnabled: boolean;
}

export interface Conversation {
  id: string;
  title: string;
  model: string;
  systemPrompt: string;
  temperature: number;
  numCtx: number;
  pinned: boolean;
  /** Asistente del que se creó la conversación; null si no se usó o fue borrado. */
  assistantId: string | null;
  shareToken: string | null;
  /** Fecha de vencimiento del enlace público activo; null si no hay enlace. */
  shareExpiresAt: string | null;
  createdAt: string;
  updatedAt: string;
  preview?: string;
  messageCount?: number;
}

export type AssistantVisibility = 'private' | 'global';
export type AssistantDocumentMode = 'docx' | 'pptx' | null;

export interface Assistant {
  id: string;
  ownerId: string | null;
  name: string;
  description: string;
  icon: string;
  systemPrompt: string;
  model: string;
  temperature: number;
  numCtx: number;
  documentMode: AssistantDocumentMode;
  visibility: AssistantVisibility;
  createdAt: string;
  updatedAt: string;
}

export interface Message {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  thinking: string;
  model: string | null;
  stats: Record<string, unknown> | null;
  stopped: boolean;
  createdAt: string;
  seq: number;
}

export interface DocumentRecord {
  id: string;
  userId: string;
  conversationId: string;
  messageId: string;
  kind: 'docx' | 'pptx';
  filename: string;
  bytes: number;
  createdAt: string;
}

export type AttachmentKind = 'txt' | 'docx' | 'xlsx' | 'pdf' | 'png' | 'jpg' | 'webp' | 'gif';

export interface AttachmentRecord {
  id: string;
  userId: string;
  conversationId: string | null;
  messageId: string | null;
  filename: string;
  kind: AttachmentKind;
  bytes: number;
  chars: number;
  truncated: boolean;
  text: string;
  imageData: Buffer | null;
  createdAt: string;
}

export type AuditEvent =
  | 'login_ok'
  | 'login_fail'
  | 'login_blocked'
  | 'logout'
  | 'user_created'
  | 'user_disabled'
  | 'user_enabled'
  | 'user_deleted'
  | 'role_changed'
  | 'user_assistants_changed'
  | 'password_reset'
  | 'password_changed'
  | 'share_created'
  | 'share_revoked'
  | 'share_access'
  | 'share_expired'
  | 'account_locked'
  | 'account_unlock'
  | 'mfa_enabled'
  | 'mfa_verified'
  | 'mfa_failed'
  | 'mfa_reset'
  | 'attachment_rejected'
  | 'default_model_changed'
  | 'assistant_layout_changed'
  | 'admin_mfa_changed'
  | 'api_token_created'
  | 'api_token_rotated'
  | 'api_token_deleted'
  | 'assistant_created'
  | 'assistant_updated'
  | 'assistant_deleted'
  | 'assistant_used';

export interface AuditEntry {
  id: string;
  createdAt: string;
  actorUserId: string | null;
  actorUsername: string | null;
  event: AuditEvent;
  targetUserId: string | null;
  targetUsername: string | null;
  ip: string | null;
  userAgent: string | null;
  detail: string | null;
}

export interface MfaChallenge {
  id: string;
  userId: string;
  purpose: 'verify' | 'enroll';
  secret: string | null;
  attempts: number;
  createdAt: string;
  expiresAt: string;
}

export type ApiTokenScope = 'chat' | 'models';

export const API_TOKEN_SCOPES: readonly ApiTokenScope[] = ['chat', 'models'];

export interface ApiToken {
  id: string;
  name: string;
  scopes: ApiTokenScope[];
  createdAt: string;
  expiresAt: string;
  lastUsedAt: string | null;
  lastUsedIp: string | null;
}

export type ApiTokenLookup =
  | {
      ok: true;
      tokenId: string;
      user: PublicUser;
      scopes: ApiTokenScope[];
      expiresAt: string;
    }
  | { ok: false; reason: 'invalid' | 'expired' };
