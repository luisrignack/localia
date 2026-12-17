import { ArrowRight, Settings2, Sparkles } from 'lucide-react';
import type { Assistant } from '../lib/types.ts';
import { cn } from '../lib/utils.ts';
import { AssistantTile } from './AssistantTile.tsx';

interface Props {
  assistants: Assistant[];
  activeKey: string | null;
  disabled?: boolean;
  onSelect: (assistant: Assistant | null) => void;
  onManage: () => void;
}

/** Idea 03: la bienvenida se convierte en un lanzador de tarjetas de asistente. */
export default function AssistantWelcome({
  assistants,
  activeKey,
  disabled,
  onSelect,
  onManage,
}: Props) {
  return (
    <div className="mx-auto w-full max-w-[740px] py-2">
      <div className="text-center">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--as-line)] bg-[var(--as-surface)] px-2.5 py-1 text-[10.5px] font-semibold uppercase tracking-[0.1em] text-[var(--as-accent-strong)]">
          <Sparkles size={12} aria-hidden="true" /> Asistentes Localia
        </span>
        <h1 className="mx-auto mt-3 max-w-[22ch] text-[26px] font-semibold leading-[1.15] tracking-[-0.025em] sm:text-[32px]">
          ¿Con quién quieres trabajar hoy?
        </h1>
        <p className="mx-auto mt-2.5 max-w-[52ch] text-[13px] leading-relaxed text-muted">
          Elige un rol para tu próxima conversación. El chat general queda siempre disponible y cada
          asistente conserva su propio rol y ajustes.
        </p>
      </div>

      <div className="as-welcome-grid mt-6">
        <button
          type="button"
          onClick={() => onSelect(null)}
          disabled={disabled}
          className={cn('as-welcome-card is-general', activeKey === 'general' && 'is-active')}
          aria-pressed={activeKey === 'general'}
        >
          <AssistantTile assistant={null} size="md" />
          <span className="as-welcome-copy">
            <h3>Chat general</h3>
            <p>Preguntas libres, sin rol ni instrucciones predefinidas.</p>
          </span>
          <ArrowRight size={16} className="shrink-0 text-[var(--as-faint)]" aria-hidden="true" />
        </button>

        {assistants.map((assistant) => {
          const active = activeKey === assistant.id;
          return (
            <button
              key={assistant.id}
              type="button"
              onClick={() => onSelect(assistant)}
              disabled={disabled}
              className={cn('as-welcome-card', active && 'is-active')}
              aria-pressed={active}
            >
              <AssistantTile assistant={assistant} size="md" />
              <h3>{assistant.name}</h3>
              <p>{assistant.description || 'Asistente personalizado listo para ayudarte.'}</p>
              <div className="as-meta">
                <span>{assistant.visibility === 'global' ? 'Global' : 'Privado'}</span>
                <span>temp {assistant.temperature.toFixed(1)}</span>
                <span>ctx {assistant.numCtx.toLocaleString('es-ES')}</span>
              </div>
            </button>
          );
        })}
      </div>

      <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
        <button type="button" onClick={onManage} className="as-manage-link">
          <Settings2 size={14} aria-hidden="true" />
          Gestionar asistentes
        </button>
        {assistants.length === 0 && (
          <span className="text-[11.5px] text-faint">
            Aún no hay asistentes publicados: puedes crear el primero.
          </span>
        )}
      </div>
    </div>
  );
}
