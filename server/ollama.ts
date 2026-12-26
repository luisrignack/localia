import { config } from './config.ts';

export interface OllamaModel {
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

interface TagsResponse {
  models?: Array<{
    name: string;
    modified_at: string;
    size: number;
    details?: {
      parameter_size?: string;
      quantization_level?: string;
      context_length?: number;
      family?: string;
    };
    capabilities?: string[];
  }>;
}

interface PsResponse {
  models?: Array<{ name: string; expires_at: string; size_vram?: number }>;
}

const timeout = () => AbortSignal.timeout(config.ollamaTimeoutMs);

async function getJson<T>(path: string): Promise<T> {
  const res = await fetch(`${config.ollamaUrl}${path}`, {
    signal: timeout(),
    headers: { accept: 'application/json' },
  });
  if (!res.ok) throw new Error(`Ollama ${path} respondió ${res.status}`);
  return (await res.json()) as T;
}

// La versión cambia solo al actualizar Ollama: se cachea, también el fallo,
// para que /api/status no espere el timeout en cada carga de la página.
const VERSION_TTL_MS = 10_000;
let versionCache: { at: number; value: string | null } | null = null;

export async function ollamaVersion(): Promise<string | null> {
  if (versionCache && Date.now() - versionCache.at < VERSION_TTL_MS) return versionCache.value;

  let value: string | null;
  try {
    const data = await getJson<{ version?: string }>('/api/version');
    value = data.version ?? null;
  } catch {
    value = null;
  }
  versionCache = { at: Date.now(), value };
  return value;
}

export async function listModels(): Promise<OllamaModel[]> {
  const [tags, ps] = await Promise.all([
    getJson<TagsResponse>('/api/tags'),
    getJson<PsResponse>('/api/ps').catch(() => ({ models: [] }) as PsResponse),
  ]);

  const running = new Map((ps.models ?? []).map((m) => [m.name, m]));

  return (tags.models ?? [])
    .filter((m) => config.modelRegex.test(m.name))
    .map((m) => {
      const live = running.get(m.name);
      return {
        name: m.name,
        size: m.size,
        modifiedAt: m.modified_at,
        params: m.details?.parameter_size ?? '',
        quant: m.details?.quantization_level ?? '',
        context: m.details?.context_length ?? null,
        family: m.details?.family ?? '',
        capabilities: m.capabilities ?? [],
        loaded: Boolean(live),
        expiresAt: live?.expires_at ?? null,
        vramBytes: live?.size_vram ?? null,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Nombres de los modelos que Ollama tiene cargados en memoria ahora mismo. */
export async function loadedModelNames(): Promise<string[]> {
  const ps = await getJson<PsResponse>('/api/ps');
  return (ps.models ?? []).map((model) => model.name);
}

export function isAllowedModel(name: string): boolean {
  return (
    typeof name === 'string' &&
    name.length > 0 &&
    name.length <= 200 &&
    config.modelRegex.test(name)
  );
}

/**
 * Valor para el campo `think` de /api/chat según el modelo y REASONING_EFFORT.
 * Devuelve `undefined` si el modelo no admite razonamiento.
 */
export function thinkingOption(
  model: Pick<OllamaModel, 'family' | 'capabilities'>,
  effort: string = config.reasoningEffort,
): boolean | string | undefined {
  if (!(model.capabilities ?? []).includes('thinking')) return undefined;
  if (effort === 'auto') return model.family === 'lfm3' ? 'low' : true;
  if (effort === 'off') return false;
  return effort;
}

/**
 * Pide a Ollama que descargue un modelo de memoria (keep_alive=0).
 * No lanza si Ollama no está disponible: es una optimización, no un requisito.
 */
export async function unloadModel(model: string): Promise<boolean> {
  try {
    const res = await fetch(`${config.ollamaUrl}/api/generate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model, keep_alive: 0 }),
      signal: timeout(),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export interface ChatChunk {
  model?: string;
  created_at?: string;
  message?: { role?: string; content?: string; thinking?: string };
  done?: boolean;
  done_reason?: string;
  total_duration?: number;
  load_duration?: number;
  prompt_eval_count?: number;
  prompt_eval_duration?: number;
  eval_count?: number;
  eval_duration?: number;
  error?: string;
}

/**
 * Envía un chat a Ollama y devuelve un iterador de trozos NDJSON.
 * El `signal` permite cancelar la generación cuando el cliente se desconecta.
 */
export async function* chatStream(
  payload: unknown,
  signal: AbortSignal,
): AsyncGenerator<ChatChunk> {
  const res = await fetch(`${config.ollamaUrl}/api/chat`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/x-ndjson' },
    body: JSON.stringify(payload),
    signal,
  });

  if (!res.ok || !res.body) {
    const detail = await res.text().catch(() => '');
    throw new Error(`Ollama respondió ${res.status}${detail ? `: ${detail.slice(0, 300)}` : ''}`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      let nl: number;
      while ((nl = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, nl).trim();
        buffer = buffer.slice(nl + 1);
        if (line) yield JSON.parse(line) as ChatChunk;
      }
    }
    if (buffer.trim()) yield JSON.parse(buffer) as ChatChunk;
  } finally {
    reader.releaseLock();
  }
}
