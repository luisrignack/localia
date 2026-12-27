export type Role = 'admin' | 'user';
export type AuthSource = 'local' | 'ldap';

/** Estilos de presentación de asistentes que el administrador puede activar. */
export type AssistantLayout =
  'sidebar' | 'rail' | 'welcome' | 'dock' | 'command' | 'panel' | 'strip';

export interface User {
  id: string;
  username: string;
  displayName: string;
  role: Role;
  source: AuthSource;
  email: string | null;
  disabled: boolean;
  createdAt: string;
  lastLoginAt: string | null;
  lockedUntil: string | null;
  lastLockAt: string | null;
  mfaEnabled: boolean;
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
  /** Marca de «compartido» (hash del token). El token en claro solo se ve al crear el enlace. */
  shareToken: string | null;
  shareExpiresAt: string | null;
  createdAt: string;
  updatedAt: string;
  preview?: string;
  messageCount?: number;
}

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
  documentMode: 'docx' | 'pptx' | null;
  visibility: 'private' | 'global';
  createdAt: string;
  updatedAt: string;
}

export interface MessageStats {
  doneReason?: string | null;
  totalDuration?: number | null;
  loadDuration?: number | null;
  promptEvalCount?: number | null;
  promptEvalDuration?: number | null;
  evalCount?: number | null;
  evalDuration?: number | null;
}

export interface DocumentMeta {
  id: string;
  kind: 'docx' | 'pptx';
  filename: string;
  bytes: number;
  createdAt: string;
  messageId: string;
  url: string;
}

export type AttachmentKind = 'txt' | 'docx' | 'xlsx' | 'pdf' | 'png' | 'jpg' | 'webp' | 'gif';

export interface AttachmentMeta {
  id: string;
  filename: string;
  kind: AttachmentKind;
  bytes: number;
  chars: number;
  truncated: boolean;
  createdAt: string;
  url: string | null;
}

export interface Message {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  thinking: string;
  model: string | null;
  stats: MessageStats | null;
  stopped: boolean;
  createdAt: string;
  seq: number;
  document?: DocumentMeta | null;
  attachments?: AttachmentMeta[];
}

export interface ModelInfo {
  name: string;
  size: number;
  modifiedAt: string;
  params: string;
  quant: string;
  context: number | null;
  family: string;
  capabilities: string[];
  loaded: boolean;
  expiresAt: string | null;
  vramBytes: number | null;
}

export interface ModelsResponse {
  online: boolean;
  version: string | null;
  models: ModelInfo[];
  fetchedAt: string;
  /** Modelo fijado para usuarios comunes. */
  defaultModel: string;
  /** Ventana de contexto máxima permitida a un usuario común. */
  maxUserContext: number;
  /** Estilo de presentación de los asistentes fijado por el administrador. */
  assistantLayout: AssistantLayout;
  error?: string;
}

export interface StatusResponse {
  ok: true;
  setupRequired?: boolean;
  authenticated?: boolean;
  user?: User | null;
  appName?: string;
  version?: string | null;
}

export interface AuthResponse {
  user?: User;
  mfaRequired?: boolean;
  setupRequired?: boolean;
}

export interface MfaSetupResponse {
  secret: string;
  otpauthUrl: string;
}

export interface AuditEntry {
  id: string;
  createdAt: string;
  actorUserId: string | null;
  actorUsername: string | null;
  event: string;
  targetUserId: string | null;
  targetUsername: string | null;
  ip: string | null;
  userAgent: string | null;
  detail: string | null;
}

export interface LiveChunk {
  thinking: string;
  content: string;
}

export type ModelPhase = 'waiting' | 'unloading' | 'loading' | 'ready';

export interface ModelStatus {
  phase: ModelPhase;
  model: string;
  blocking?: string;
  releasing?: string;
}

export interface UsageRow {
  messages: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  totalDurationMs: number;
}

export interface UsageSummary {
  totals: UsageRow;
  byUser: Array<UsageRow & { userId: string; username: string }>;
  byModel: Array<UsageRow & { model: string }>;
}

export type ApiTokenScope = 'chat' | 'models';

export interface ApiToken {
  id: string;
  name: string;
  scopes: ApiTokenScope[];
  createdAt: string;
  expiresAt: string;
  lastUsedAt: string | null;
  lastUsedIp: string | null;
}
