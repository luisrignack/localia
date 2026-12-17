import type { FastifyInstance } from 'fastify';
import { config } from '../config.ts';
import { authenticate } from '../security.ts';
import { listModels, ollamaVersion, type OllamaModel } from '../ollama.ts';
import * as store from '../store.ts';
import type { AssistantLayout } from '../store.ts';

interface ModelsPayload {
  online: boolean;
  version: string | null;
  models: OllamaModel[];
  fetchedAt: string;
  /** Modelo fijado para usuarios comunes (solo informativo para el cliente). */
  defaultModel: string;
  /** Ventana de contexto máxima permitida a un usuario común. */
  maxUserContext: number;
  /** Estilo de presentación de los asistentes fijado por el administrador. */
  assistantLayout: AssistantLayout;
}

const FALLBACK_MODEL = 'gemma4:e2b-it-qat';

export function resolveDefaultModel(): string {
  return (
    store.getDefaultModel() || config.defaultModelEnv || config.defaultUserModel || FALLBACK_MODEL
  );
}

let cache: { at: number; data: ModelsPayload } | null = null;
const TTL_MS = 5_000;

export default async function modelRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/models', { preHandler: authenticate }, async (req) => {
    const defaultModel = resolveDefaultModel();
    const assistantLayout = store.getAssistantLayout();
    const isAdmin = req.auth?.user?.role === 'admin';

    // Los usuarios comunes solo ven el modelo fijado. El administrador ve
    // la lista completa para poder elegir otro en sus conversaciones y para
    // fijar el modelo de los usuarios comunes.
    const filterForUser = (all: OllamaModel[]): OllamaModel[] => {
      if (isAdmin) return all;
      return all.filter((m) => m.name === defaultModel);
    };

    if (cache && Date.now() - cache.at < TTL_MS) {
      const cached = cache.data;
      return {
        ...cached,
        defaultModel,
        maxUserContext: config.maxUserContext,
        assistantLayout,
        models: filterForUser(cached.models),
      };
    }

    try {
      const [models, version] = await Promise.all([listModels(), ollamaVersion()]);
      const data: ModelsPayload = {
        online: true,
        version,
        models: filterForUser(models),
        fetchedAt: new Date().toISOString(),
        defaultModel,
        maxUserContext: config.maxUserContext,
        assistantLayout,
      };
      cache = { at: Date.now(), data: { ...data, models } };
      return data;
    } catch {
      cache = null;
      return {
        online: false,
        version: null,
        models: [] as OllamaModel[],
        fetchedAt: new Date().toISOString(),
        defaultModel,
        maxUserContext: config.maxUserContext,
        assistantLayout,
        error: 'No se pudo contactar con Ollama',
      };
    }
  });
}
