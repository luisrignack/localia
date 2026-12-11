import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

// Carga .env si existe; las variables ya definidas en el entorno tienen prioridad.
if (existsSync('.env')) {
  try {
    process.loadEnvFile('.env');
  } catch (err) {
    console.warn(`No se pudo cargar .env: ${err instanceof Error ? err.message : err}`);
  }
}

const bool = (v: string | undefined, def: boolean): boolean => {
  if (v === undefined || v === '') return def;
  return ['1', 'true', 'yes', 'on'].includes(v.toLowerCase());
};

const int = (v: string | undefined, def: number, min: number, max: number): number => {
  const n = Number.parseInt(v ?? '', 10);
  if (!Number.isFinite(n)) return def;
  return Math.min(Math.max(n, min), max);
};

const ollama = (process.env.OLLAMA_URL ?? 'http://127.0.0.1:11434').replace(/\/+$/, '');
const modelPattern = process.env.MODEL_PATTERN ?? '^gemma4';

let modelRegex: RegExp;
try {
  modelRegex = new RegExp(modelPattern, 'i');
} catch {
  throw new Error(`MODEL_PATTERN no es una expresión regular válida: ${modelPattern}`);
}

export const config = {
  host: process.env.HOST ?? '127.0.0.1',
  port: int(process.env.PORT, 3000, 1, 65535),

  dataDir: resolve(process.env.DATA_DIR ?? 'data'),
  webDir: resolve(process.env.WEB_DIR ?? resolve(import.meta.dirname, '..', 'dist')),

  ollamaUrl: ollama,
  ollamaTimeoutMs: int(process.env.OLLAMA_TIMEOUT_MS, 10_000, 1_000, 120_000),
  modelPattern,
  modelRegex,
  unloadOnSwitch: bool(process.env.UNLOAD_ON_MODEL_SWITCH, true),

  cookieSecure: bool(process.env.COOKIE_SECURE, false),
  sessionDays: int(process.env.SESSION_DAYS, 30, 1, 365),
  trustProxy: bool(process.env.TRUST_PROXY, false),

  maxBodyBytes: int(process.env.MAX_BODY_BYTES, 2 * 1024 * 1024, 16 * 1024, 16 * 1024 * 1024),
  streamTimeoutMs: int(process.env.STREAM_TIMEOUT_MS, 10 * 60 * 1000, 30_000, 60 * 60 * 1000),

  appName: process.env.APP_NAME ?? 'IA Local',
  registrationOpen: bool(process.env.ALLOW_REGISTRATION, false),
};

export const SESSION_COOKIE = 'localia_session';
export const CSRF_COOKIE = 'localia_csrf';
