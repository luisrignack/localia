import type { Assistant, AssistantLayout } from './types.ts';

export type AssistantTone =
  | 'general'
  | 'k8s'
  | 'tf'
  | 'docker'
  | 'linux'
  | 'python'
  | 'ansible'
  | 'php'
  | 'postgres'
  | 'cicd'
  | 'obs'
  | 'arch';

export const DEFAULT_ASSISTANT_LAYOUT: AssistantLayout = 'sidebar';

export const ASSISTANT_LAYOUT_VALUES: AssistantLayout[] = [
  'sidebar',
  'rail',
  'welcome',
  'dock',
  'command',
  'panel',
  'strip',
];

export function isAssistantLayout(value: unknown): value is AssistantLayout {
  return typeof value === 'string' && (ASSISTANT_LAYOUT_VALUES as string[]).includes(value);
}

export interface AssistantLayoutOption {
  id: AssistantLayout;
  name: string;
  number: string;
  description: string;
  ideal: string;
}

/** Catálogo de estilos. El orden coincide con las maquetas de `design/asistentes/`. */
export const ASSISTANT_LAYOUT_OPTIONS: AssistantLayoutOption[] = [
  {
    id: 'sidebar',
    number: '01',
    name: 'Bandeja en la barra lateral',
    description:
      'Cuadrícula 2×2 de tarjetas con el cuadrado redondeado y el nombre bajo «Nuevo chat».',
    ideal: 'Uso diario con pocos asistentes. Siempre visible.',
  },
  {
    id: 'rail',
    number: '02',
    name: 'Riel vertical de iconos',
    description: 'Riel estrecho en el borde izquierdo, con tooltip y cambio de rol a un clic.',
    ideal: 'Equipos con muchos asistentes y máximo espacio para el chat.',
  },
  {
    id: 'welcome',
    number: '03',
    name: 'Bienvenida con tarjetas',
    description:
      'La pantalla inicial se convierte en un lanzador con tarjetas descriptivas y sus ajustes.',
    ideal: 'Dar a conocer los asistentes desde el primer día.',
  },
  {
    id: 'dock',
    number: '04',
    name: 'Dock sobre el compositor',
    description: 'Barra flotante de cristal cálido suspendida encima de la caja de texto.',
    ideal: 'Conversaciones largas; los asistentes quedan siempre a mano.',
  },
  {
    id: 'command',
    number: '05',
    name: 'Selector en cabecera + paleta',
    description:
      'Botón compacto en la cabecera que abre una paleta centrada con buscador (Ctrl/Cmd + K).',
    ideal: 'Catálogos amplios y usuarios avanzados.',
  },
  {
    id: 'panel',
    number: '06',
    name: 'Panel lateral derecho',
    description:
      'Cajón cálido con tarjetas descriptivas, buscador y estado activo; se pliega desde la cabecera.',
    ideal: 'Explicar el rol y los ajustes antes de elegir.',
  },
  {
    id: 'strip',
    number: '07',
    name: 'Cinta sobre el compositor',
    description:
      'Chips horizontales con el cuadrado redondeado y el nombre, justo encima de la caja de texto.',
    ideal: 'Cambiar de rol sin perder el hilo; se desplaza en móvil.',
  },
];

const TONES: AssistantTone[] = [
  'k8s',
  'tf',
  'docker',
  'linux',
  'python',
  'ansible',
  'php',
  'postgres',
  'cicd',
  'obs',
  'arch',
];

/**
 * Asigna un tono estable a cada asistente. Los iconos de tecnología tienen un
 * color inspirado en su marca; los personalizados reciben uno derivado de su
 * identificador.
 */
export function assistantTone(
  assistant?: Pick<Assistant, 'id' | 'name' | 'icon'> | null,
): AssistantTone {
  if (!assistant) return 'general';
  switch (assistant.icon) {
    case 'boxes':
      return 'k8s';
    case 'file-text':
      return 'tf';
    case 'container':
    case 'server':
      return 'docker';
    case 'terminal':
      return 'linux';
    case 'python':
      return 'python';
    case 'ansible':
      return 'ansible';
    case 'php':
      return 'php';
    case 'database':
      return 'postgres';
    case 'search':
      return 'cicd';
    case 'shield':
      return 'obs';
    case 'code':
      return 'arch';
    default: {
      let hash = 0;
      const key = `${assistant.id}:${assistant.name}`;
      for (let i = 0; i < key.length; i += 1) hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
      return TONES[hash % TONES.length];
    }
  }
}
