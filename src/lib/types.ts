export type Role = 'admin' | 'user';
export type AuthSource = 'local' | 'ldap';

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
}

export interface Conversation {
  id: string;
  title: string;
  model: string;
  systemPrompt: string;
  temperature: number;
  numCtx: number;
  pinned: boolean;
  /** Marca de «compartido» (hash del token). El token en claro solo se ve al crear el enlace. */
  shareToken: string | null;
  shareExpiresAt: string | null;
  createdAt: string;
  updatedAt: string;
  preview?: string;
  messageCount?: number;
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

export type AttachmentKind =
  | 'txt'
  | 'docx'
  | 'xlsx'
  | 'pdf'
  | 'png'
  | 'jpg'
  | 'webp'
  | 'gif';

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
  error?: string;
}

export interface StatusResponse {
  setupRequired: boolean;
  authenticated: boolean;
  user: User | null;
  appName: string;
  version: string | null;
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
