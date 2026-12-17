import {
  Activity,
  Bot,
  Boxes,
  Code,
  Container,
  Database,
  FileText,
  GitBranch,
  Layers,
  MessageSquare,
  Search,
  Server,
  Shield,
  Terminal,
} from 'lucide-react';

interface SvgIconProps {
  size?: number;
  className?: string;
  'aria-hidden'?: boolean | 'true' | 'false';
}

function SvgIcon({
  size = 14,
  className,
  children,
  fill = 'none',
}: SvgIconProps & { children: React.ReactNode; fill?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={fill}
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

/** Marca de dos serpientes entrelazadas para identificar Python. */
function PythonIcon(props: SvgIconProps) {
  const snake =
    'M12 3.5c-2.6 0-4 1-4 2.8v2.2h4.5c1.7 0 3 1.3 3 3v1h2.8c2 0 3.2-1.1 3.2-2.9V6.3c0-1.8-1.3-2.8-3.5-2.8H12Z';
  return (
    <SvgIcon {...props}>
      <path d={snake} strokeWidth="1.7" />
      <path d={snake} strokeWidth="1.7" transform="rotate(180 12 12)" />
      <circle cx="9.7" cy="6.1" r="1" fill="currentColor" stroke="none" />
      <circle cx="14.3" cy="17.9" r="1" fill="currentColor" stroke="none" />
    </SvgIcon>
  );
}

/** A estilizada para identificar Ansible. */
function AnsibleIcon(props: SvgIconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M5.2 19.5 12 4l6.8 15.5" />
      <path d="M8.6 13.6h6.8" />
      <circle cx="12" cy="19.5" r="0.9" fill="currentColor" stroke="none" />
    </SvgIcon>
  );
}

/** Marca «php» para identificar PHP. */
function PhpIcon(props: SvgIconProps) {
  return (
    <SvgIcon {...props}>
      <text
        x="12"
        y="15.7"
        textAnchor="middle"
        fontSize="10.5"
        fontWeight="800"
        fontFamily="Arial, Helvetica, sans-serif"
        fill="currentColor"
        stroke="none"
      >
        php
      </text>
    </SvgIcon>
  );
}

const ICONS = {
  bot: Bot,
  boxes: Boxes,
  server: Server,
  'file-text': FileText,
  code: Code,
  shield: Shield,
  search: Search,
  // Iconos cálidos usados por los asistentes y por el chat general en las
  // distintas ubicaciones (se mantienen también para datos ya guardados).
  message: MessageSquare,
  layers: Layers,
  container: Container,
  branch: GitBranch,
  activity: Activity,
  // Iconos de tecnología: cada uno tiene su tono cálido en assistantLayout.ts
  // y se muestra pequeño dentro del cuadrado redondeado del asistente.
  terminal: Terminal,
  python: PythonIcon,
  ansible: AnsibleIcon,
  php: PhpIcon,
  database: Database,
} as const;

export type AssistantIconName = keyof typeof ICONS;

export const ASSISTANT_ICON_OPTIONS: Array<{ value: AssistantIconName; label: string }> = [
  { value: 'boxes', label: 'Kubernetes / cajas' },
  { value: 'container', label: 'Docker / contenedores' },
  { value: 'terminal', label: 'Linux / terminal' },
  { value: 'python', label: 'Python' },
  { value: 'ansible', label: 'Ansible' },
  { value: 'php', label: 'PHP' },
  { value: 'database', label: 'PostgreSQL / base de datos' },
  { value: 'server', label: 'Servidor' },
  { value: 'bot', label: 'Asistente general' },
  { value: 'file-text', label: 'Documentos' },
  { value: 'code', label: 'Código' },
  { value: 'shield', label: 'Seguridad' },
  { value: 'search', label: 'Búsqueda' },
];

export function AssistantIcon({
  icon,
  size = 14,
  className,
}: {
  icon?: string;
  size?: number;
  className?: string;
}) {
  const Component = ICONS[(icon ?? 'bot') as AssistantIconName] ?? Bot;
  return <Component size={size} className={className} aria-hidden="true" />;
}
