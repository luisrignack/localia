// Saludo de la pantalla de bienvenida: saluda por su nombre según la hora del
// día y elige una pregunta distinta en cada acceso, evitando repetir las
// últimas que vio ese usuario.

export type WelcomePeriod = 'morning' | 'afternoon' | 'evening';

const OPENING_QUESTIONS = [
  '¿En qué estás pensando?',
  '¿Qué ideas nuevas tenemos hoy?',
  '¿Qué necesitas resolver hoy?',
  '¿Te ayudo con algo?',
  'Dime qué tienes entre manos y arrancamos.',
  '¿Por dónde empezamos?',
  '¿Qué desafío te gustaría que enfrentemos juntos?',
  '¿Qué construimos hoy?',
  '¿Te ayudo con algo? Dime el objetivo y vemos cómo llegar.',
  '¿Qué te gustaría resolver hoy? Yo pongo el método, tú el contexto.',
  '¿Qué pensamos hoy?',
  '¿Ideas nuevas?',
  '¿Te ayudo?',
  '¿Por dónde vamos?',
  '¿Qué atacamos?',
  '¿Empezamos?',
] as const;

const CONTINUITY_QUESTIONS = [
  '¿Retomamos lo de la última vez o arrancamos algo nuevo?',
  '¿Seguimos con lo pendiente o cambiamos de tema?',
  '¿Cómo quedó aquello que estábamos viendo?',
  '¿Avanzamos con lo de ayer o hay algo nuevo?',
] as const;

// Frases que encajan mejor con cada momento del día; el resto sigue entrando
// en la rotación con menos peso.
const MORNING_PREFERRED = new Set<string>([
  '¿Qué ideas nuevas tenemos hoy?',
  '¿Qué pensamos hoy?',
  '¿Ideas nuevas?',
  '¿Qué construimos hoy?',
  '¿Por dónde empezamos?',
  '¿Empezamos?',
]);

const AFTERNOON_PREFERRED = new Set<string>([
  '¿Qué necesitas resolver hoy?',
  '¿Qué te gustaría resolver hoy? Yo pongo el método, tú el contexto.',
  '¿Qué desafío te gustaría que enfrentemos juntos?',
  '¿Te ayudo con algo? Dime el objetivo y vemos cómo llegar.',
  '¿Qué atacamos?',
  '¿Por dónde vamos?',
]);

const PREFERRED_WEIGHT = 2;
const CONTINUITY_WEIGHT = 2;
const RECENT_LIMIT = 3;
const STORAGE_PREFIX = 'localia.welcome.';

export function periodFor(date: Date): WelcomePeriod {
  const hour = date.getHours();
  if (hour >= 5 && hour < 12) return 'morning';
  if (hour >= 12 && hour < 20) return 'afternoon';
  return 'evening';
}

export function greetingFor(date: Date): string {
  const period = periodFor(date);
  if (period === 'morning') return 'Buenos días';
  if (period === 'afternoon') return 'Buenas tardes';
  return 'Buenas noches';
}

/**
 * Elige la pregunta de apertura. Con historial previo se mezcla el bloque de
 * continuidad; dentro de cada bloque pesa más lo que encaja con la hora.
 */
export function pickWelcomeQuestion(
  options: {
    hasHistory?: boolean;
    now?: Date;
    recent?: readonly string[];
    random?: () => number;
  } = {},
): string {
  const now = options.now ?? new Date();
  const random = options.random ?? Math.random;
  const period = periodFor(now);
  const preferred =
    period === 'morning' ? MORNING_PREFERRED : period === 'afternoon' ? AFTERNOON_PREFERRED : null;
  const recent = new Set(options.recent ?? []);

  const candidates: { question: string; weight: number }[] = [];
  for (const question of OPENING_QUESTIONS) {
    candidates.push({ question, weight: preferred?.has(question) ? PREFERRED_WEIGHT : 1 });
  }
  if (options.hasHistory) {
    for (const question of CONTINUITY_QUESTIONS) {
      candidates.push({ question, weight: CONTINUITY_WEIGHT });
    }
  }

  const available = candidates.filter((item) => !recent.has(item.question));
  const pool = available.length ? available : candidates;
  let target = random() * pool.reduce((sum, item) => sum + item.weight, 0);
  for (const item of pool) {
    target -= item.weight;
    if (target < 0) return item.question;
  }
  return pool[pool.length - 1].question;
}

type ReadableStorage = Pick<Storage, 'getItem'>;
type WritableStorage = Pick<Storage, 'getItem' | 'setItem'>;

const keyFor = (userId: string) => `${STORAGE_PREFIX}${userId}`;

export function readRecentQuestions(
  userId: string,
  storage: ReadableStorage = localStorage,
): string[] {
  try {
    const raw = storage.getItem(keyFor(userId));
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === 'string')
      : [];
  } catch {
    return [];
  }
}

export function rememberQuestion(
  userId: string,
  question: string,
  storage: WritableStorage = localStorage,
): void {
  try {
    const recent = readRecentQuestions(userId, storage);
    const next = [...recent.filter((item) => item !== question), question].slice(-RECENT_LIMIT);
    storage.setItem(keyFor(userId), JSON.stringify(next));
  } catch {
    /* almacenamiento no disponible: la rotación sigue siendo aleatoria */
  }
}
