import type { FastifyInstance } from 'fastify';
import { authenticate } from '../security.ts';
import { listModels, ollamaVersion, type OllamaModel } from '../ollama.ts';

interface ModelsPayload {
  online: boolean;
  version: string | null;
  models: OllamaModel[];
  fetchedAt: string;
}

let cache: { at: number; data: ModelsPayload } | null = null;
const TTL_MS = 5_000;

export default async function modelRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/models', { preHandler: authenticate }, async () => {
    if (cache && Date.now() - cache.at < TTL_MS) return cache.data;

    try {
      const [models, version] = await Promise.all([listModels(), ollamaVersion()]);
      const data: ModelsPayload = {
        online: true,
        version,
        models,
        fetchedAt: new Date().toISOString(),
      };
      cache = { at: Date.now(), data };
      return data;
    } catch {
      cache = null;
      return {
        online: false,
        version: null,
        models: [],
        fetchedAt: new Date().toISOString(),
        error: 'No se pudo contactar con Ollama',
      };
    }
  });
}
