import type {
  ApiToken,
  ApiTokenScope,
  Assistant,
  AssistantLayout,
  AttachmentMeta,
  AuditEntry,
  AuthResponse,
  Conversation,
  DocumentMeta,
  Message,
  MfaSetupResponse,
  ModelsResponse,
  ModelStatus,
  StatusResponse,
  UsageSummary,
  User,
} from './types.ts';

export class ApiError extends Error {
  status: number;
  field?: string | null;

  constructor(status: number, message: string, field?: string | null) {
    super(message);
    this.status = status;
    this.field = field ?? null;
  }
}

export const UNAUTHORIZED_EVENT = 'localia:unauthorized';

function csrfToken(): string {
  const match = document.cookie.match(/(?:^|;\s*)localia_csrf=([^;]+)/);
  return match?.[1] ? decodeURIComponent(match[1]) : '';
}

async function request<T>(
  path: string,
  options: { method?: string; body?: unknown; signal?: AbortSignal } = {},
): Promise<T> {
  const method = options.method ?? 'GET';
  const headers: Record<string, string> = { accept: 'application/json' };

  if (method !== 'GET' && method !== 'HEAD') {
    headers['x-csrf-token'] = csrfToken();
    if (options.body !== undefined) headers['content-type'] = 'application/json';
  }

  const res = await fetch(path, {
    method,
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
    credentials: 'same-origin',
    signal: options.signal,
  });

  if (res.status === 401) {
    window.dispatchEvent(new CustomEvent(UNAUTHORIZED_EVENT));
  }

  if (!res.ok) {
    let message = `Error ${res.status}`;
    let field: string | null = null;
    try {
      const data = (await res.json()) as { error?: string; field?: string | null };
      if (data?.error) message = data.error;
      field = data?.field ?? null;
    } catch {
      /* respuesta sin JSON */
    }
    throw new ApiError(res.status, message, field);
  }

  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

/* ------------------------------------------------------------------ */
/* Autenticación                                                       */
/* ------------------------------------------------------------------ */

async function uploadFile(file: File): Promise<AttachmentMeta> {
  const res = await fetch(`/api/attachments?name=${encodeURIComponent(file.name)}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/octet-stream',
      accept: 'application/json',
      'x-csrf-token': csrfToken(),
    },
    body: file,
    credentials: 'same-origin',
    // Sin límite, una subida colgada deja el botón de enviar bloqueado.
    signal: AbortSignal.timeout(120_000),
  });

  if (res.status === 401) window.dispatchEvent(new CustomEvent(UNAUTHORIZED_EVENT));

  if (!res.ok) {
    let message = `Error ${res.status}`;
    try {
      const data = (await res.json()) as { error?: string };
      if (data?.error) message = data.error;
    } catch {
      /* respuesta sin JSON */
    }
    throw new ApiError(res.status, message);
  }

  const data = (await res.json()) as { attachment: AttachmentMeta };
  return data.attachment;
}

export const api = {
  status: () => request<StatusResponse>('/api/status'),

  uploadFile,

  deleteAttachment: (id: string) => request<void>(`/api/attachments/${id}`, { method: 'DELETE' }),

  login: (username: string, password: string) =>
    request<AuthResponse>('/api/auth/login', {
      method: 'POST',
      body: { username, password },
    }),

  setup: (input: { username: string; password: string; displayName?: string }) =>
    request<AuthResponse>('/api/setup', { method: 'POST', body: input }),

  mfaSetup: () => request<MfaSetupResponse>('/api/auth/mfa/setup', { method: 'POST' }),

  mfaVerify: (code: string) =>
    request<{ user: User }>('/api/auth/mfa/verify', {
      method: 'POST',
      body: { code },
    }),

  logout: () => request<{ ok: true }>('/api/auth/logout', { method: 'POST' }),

  me: () => request<{ user: User }>('/api/me'),

  changePassword: (currentPassword: string, newPassword: string) =>
    request<{ ok: true }>('/api/me/password', {
      method: 'POST',
      body: { currentPassword, newPassword },
    }),

  /* Modelos */
  models: () => request<ModelsResponse>('/api/models'),

  switchModel: (model: string) =>
    request<{ model: string; pending: string[] }>('/api/models/switch', {
      method: 'POST',
      body: { model },
    }),

  /* Conversaciones */
  conversations: (q = '', signal?: AbortSignal) =>
    request<{ conversations: Conversation[] }>(
      `/api/conversations${q ? `?q=${encodeURIComponent(q)}` : ''}`,
      { signal },
    ),

  conversation: (id: string, signal?: AbortSignal) =>
    request<{ conversation: Conversation; messages: Message[] }>(`/api/conversations/${id}`, {
      signal,
    }),

  sharedConversation: (token: string, signal?: AbortSignal) =>
    request<{
      conversation: {
        title: string;
        model: string;
        createdAt: string;
        updatedAt: string;
      };
      messages: Message[];
    }>(`/api/shared/${encodeURIComponent(token)}`, { signal }),

  shareConversation: (id: string) =>
    request<{ token: string; conversation: Conversation }>(`/api/conversations/${id}/share`, {
      method: 'POST',
    }),

  unshareConversation: (id: string) =>
    request<{ conversation: Conversation }>(`/api/conversations/${id}/share`, { method: 'DELETE' }),

  convertMessageDocument: (conversationId: string, messageId: string, kind: 'docx' | 'pptx') =>
    request<{ document: DocumentMeta; created: boolean }>(
      `/api/conversations/${conversationId}/messages/${messageId}/document`,
      { method: 'POST', body: { kind } },
    ),

  createConversation: (input: {
    model: string;
    systemPrompt?: string;
    temperature?: number;
    numCtx?: number;
  }) =>
    request<{ conversation: Conversation }>('/api/conversations', { method: 'POST', body: input }),

  updateConversation: (
    id: string,
    patch: Partial<
      Pick<Conversation, 'title' | 'model' | 'systemPrompt' | 'temperature' | 'numCtx' | 'pinned'>
    >,
  ) =>
    request<{ conversation: Conversation; modelSwitch?: { pending: string[] } | null }>(
      `/api/conversations/${id}`,
      {
        method: 'PATCH',
        body: patch,
      },
    ),

  editMessage: (conversationId: string, messageId: string, content: string) =>
    request<{ message: Message; deletedMessageIds: string[] }>(
      `/api/conversations/${conversationId}/messages/${messageId}`,
      { method: 'PATCH', body: { content } },
    ),

  deleteConversation: (id: string) =>
    request<void>(`/api/conversations/${id}`, { method: 'DELETE' }),

  exportUrl: (id: string, format: 'md' | 'json') =>
    `/api/conversations/${id}/export?format=${format}`,

  /* Asistentes reutilizables */
  assistants: () =>
    request<{ assistants: Assistant[]; layout: AssistantLayout; enabled: boolean }>(
      '/api/assistants',
    ),

  createAssistant: (input: {
    name: string;
    description?: string;
    icon?: string;
    systemPrompt?: string;
    model: string;
    temperature?: number;
    numCtx?: number;
    documentMode?: 'docx' | 'pptx' | null;
    visibility?: 'private' | 'global';
  }) => request<{ assistant: Assistant }>('/api/assistants', { method: 'POST', body: input }),

  updateAssistant: (
    id: string,
    patch: Partial<{
      name: string;
      description: string;
      icon: string;
      systemPrompt: string;
      model: string;
      temperature: number;
      numCtx: number;
      documentMode: 'docx' | 'pptx' | null;
      visibility: 'private' | 'global';
    }>,
  ) => request<{ assistant: Assistant }>(`/api/assistants/${id}`, { method: 'PATCH', body: patch }),

  deleteAssistant: (id: string) => request<void>(`/api/assistants/${id}`, { method: 'DELETE' }),

  startAssistantConversation: (id: string) =>
    request<{ conversation: Conversation }>(`/api/assistants/${id}/conversations`, {
      method: 'POST',
    }),

  /* Administración */
  getDefaultModel: () => request<{ model: string }>('/api/admin/settings/default-model'),

  setDefaultModel: (model: string) =>
    request<{ model: string; modelSwitch?: { pending: string[] } | null }>(
      '/api/admin/settings/default-model',
      {
        method: 'PATCH',
        body: { model },
      },
    ),

  getAssistantLayout: () =>
    request<{ layout: AssistantLayout }>('/api/admin/settings/assistant-layout'),

  setAssistantLayout: (layout: AssistantLayout) =>
    request<{ layout: AssistantLayout }>('/api/admin/settings/assistant-layout', {
      method: 'PATCH',
      body: { layout },
    }),

  getAdminMfa: () => request<{ required: boolean }>('/api/admin/settings/admin-mfa'),

  setAdminMfa: (required: boolean) =>
    request<{ required: boolean; enrollmentRequired?: boolean }>('/api/admin/settings/admin-mfa', {
      method: 'PATCH',
      body: { required },
    }),

  listUsers: () => request<{ users: User[] }>('/api/admin/users'),

  createUser: (input: {
    username: string;
    password: string;
    displayName?: string;
    role?: 'admin' | 'user';
  }) => request<{ user: User }>('/api/admin/users', { method: 'POST', body: input }),

  updateUserRole: (id: string, role: 'admin' | 'user') =>
    request<{ user: User }>(`/api/admin/users/${id}/role`, { method: 'PATCH', body: { role } }),

  resetPassword: (id: string, password: string) =>
    request<{ ok: true }>(`/api/admin/users/${id}/password`, {
      method: 'POST',
      body: { password },
    }),

  setUserDisabled: (id: string, disabled: boolean) =>
    request<{ user: User }>(`/api/admin/users/${id}/disabled`, {
      method: 'PATCH',
      body: { disabled },
    }),

  setUserAssistants: (id: string, enabled: boolean) =>
    request<{ user: User }>(`/api/admin/users/${id}/assistants`, {
      method: 'PATCH',
      body: { enabled },
    }),

  unlockUser: (id: string) =>
    request<{ ok: true }>(`/api/admin/users/${id}/unlock`, { method: 'POST' }),

  resetUserMfa: (id: string) =>
    request<{ user: User }>(`/api/admin/users/${id}/mfa`, { method: 'DELETE' }),

  auditLog: (limit = 300) => request<{ entries: AuditEntry[] }>(`/api/admin/audit?limit=${limit}`),

  deleteUser: (id: string) => request<void>(`/api/admin/users/${id}`, { method: 'DELETE' }),

  usage: () => request<{ usage: UsageSummary }>('/api/admin/usage'),

  listApiTokens: () => request<{ tokens: ApiToken[] }>('/api/me/api-tokens'),

  createApiToken: (input: { name: string; scopes?: ApiTokenScope[]; expiresInDays?: number }) =>
    request<{ token: string; apiToken: ApiToken }>('/api/me/api-tokens', {
      method: 'POST',
      body: input,
    }),

  rotateApiToken: (id: string, expiresInDays?: number) =>
    request<{ token: string; apiToken: ApiToken }>(`/api/me/api-tokens/${id}/rotate`, {
      method: 'POST',
      body: { expiresInDays },
    }),

  deleteApiToken: (id: string) => request<void>(`/api/me/api-tokens/${id}`, { method: 'DELETE' }),
};

/* ------------------------------------------------------------------ */
/* Streaming de mensajes (SSE sobre POST)                              */
/* ------------------------------------------------------------------ */

export interface StreamHandlers {
  onMeta?: (data: {
    conversationId: string;
    userMessage: Message | null;
    title: string;
    documentKind?: 'docx' | 'pptx' | null;
    attachments?: AttachmentMeta[];
    numCtx?: number | null;
  }) => void;
  onModelStatus?: (status: ModelStatus) => void;
  onThinking?: (text: string) => void;
  onToken?: (text: string) => void;
  onDone?: (data: {
    message: Message | null;
    stats: Record<string, unknown> | null;
    stopped: boolean;
    title: string;
    failed?: string | null;
    document?: DocumentMeta | null;
    documentError?: string | null;
  }) => void;
  onError?: (message: string) => void;
}

export async function streamMessage(
  conversationId: string,
  body: {
    content?: string;
    regenerate?: boolean;
    document?: 'docx' | 'pptx';
    attachmentIds?: string[];
  },
  handlers: StreamHandlers,
  signal: AbortSignal,
): Promise<void> {
  const res = await fetch(`/api/conversations/${conversationId}/messages`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'text/event-stream',
      'x-csrf-token': csrfToken(),
    },
    body: JSON.stringify(body),
    credentials: 'same-origin',
    signal,
  });

  if (!res.ok) {
    let message = `Error ${res.status}`;
    try {
      const data = (await res.json()) as { error?: string };
      if (data?.error) message = data.error;
    } catch {
      /* sin cuerpo JSON */
    }
    throw new ApiError(res.status, message);
  }

  if (!res.body) throw new ApiError(500, 'El servidor no devolvió un stream');

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  const dispatch = (block: string): void => {
    let event = 'message';
    const dataLines: string[] = [];

    for (const rawLine of block.split('\n')) {
      const line = rawLine.replace(/\r$/, '');
      if (line.startsWith('event:')) event = line.slice(6).trim();
      else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
    }
    if (!dataLines.length) return;

    let payload: unknown;
    try {
      payload = JSON.parse(dataLines.join('\n'));
    } catch {
      return;
    }

    switch (event) {
      case 'meta':
        handlers.onMeta?.(payload as never);
        break;
      case 'model-status':
        handlers.onModelStatus?.(payload as ModelStatus);
        break;
      case 'thinking':
        handlers.onThinking?.((payload as { text: string }).text);
        break;
      case 'token':
        handlers.onToken?.((payload as { text: string }).text);
        break;
      case 'done':
        handlers.onDone?.(payload as never);
        break;
      case 'error':
        handlers.onError?.((payload as { message: string }).message);
        break;
      default:
        break;
    }
  };

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      let boundary: number;
      while ((boundary = buffer.indexOf('\n\n')) >= 0) {
        const block = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary + 2);
        if (block.trim()) dispatch(block);
      }
    }
    if (buffer.trim()) dispatch(buffer);
  } finally {
    reader.releaseLock();
  }
}
