export type Role = 'admin' | 'user';
export type AuthSource = 'local' | 'ldap';

export interface User {
  id: string;
  username: string;
  displayName: string;
  role: Role;
  source: AuthSource;
  email: string | null;
  createdAt: string;
  lastLoginAt: string | null;
}

export interface Conversation {
  id: string;
  title: string;
  model: string;
  systemPrompt: string;
  temperature: number;
  numCtx: number;
  pinned: boolean;
  shareToken: string | null;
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

export type AttachmentKind = 'txt' | 'docx' | 'xlsx' | 'pdf';

export interface AttachmentMeta {
  id: string;
  filename: string;
  kind: AttachmentKind;
  bytes: number;
  chars: number;
  truncated: boolean;
  createdAt: string;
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
  error?: string;
}

export interface StatusResponse {
  setupRequired: boolean;
  authenticated: boolean;
  user: User | null;
  appName: string;
  version: string | null;
}

export interface LiveChunk {
  thinking: string;
  content: string;
}
