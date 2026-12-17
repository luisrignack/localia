import { Settings2 } from 'lucide-react';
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

function RailTip({ name, meta }: { name: string; meta?: string }) {
  return (
    <span className="as-tooltip max-md:hidden" role="tooltip">
      {name}
      {meta && <small>{meta}</small>}
    </span>
  );
}

/** Idea 02: riel vertical de cuadrados redondeados; en móvil pasa a barra inferior. */
export default function AssistantRail({
  assistants,
  activeKey,
  disabled,
  onSelect,
  onManage,
}: Props) {
  return (
    <aside
      className={cn(
        'as-rail fixed inset-x-0 bottom-0 z-30 flex h-[64px] shrink-0 flex-row items-center gap-1 overflow-x-auto border-t px-2',
        'md:static md:h-auto md:w-[72px] md:flex-col md:gap-1.5 md:overflow-visible md:border-r md:border-t-0 md:px-2 md:py-3',
      )}
      aria-label="Asistentes"
    >
      <span className="hidden h-11 w-11 shrink-0 place-items-center rounded-[15px] border border-[var(--as-line)] bg-[var(--as-surface)] md:grid">
        <img
          src="/brand/etecsa-mark.png"
          alt="ETECSA"
          className="h-6 w-6 object-contain dark:hidden"
        />
        <img
          src="/brand/etecsa-mark-dark.png"
          alt="ETECSA"
          className="hidden h-6 w-6 object-contain dark:block"
        />
      </span>
      <span className="hidden h-px w-7 shrink-0 bg-[var(--as-line)] md:block" aria-hidden="true" />

      <button
        type="button"
        onClick={() => onSelect(null)}
        disabled={disabled}
        className={cn('group as-rail-btn', activeKey === 'general' && 'is-active')}
        aria-label="Chat general"
        aria-pressed={activeKey === 'general'}
      >
        {activeKey === 'general' && <span className="as-rail-marker" aria-hidden="true" />}
        <AssistantTile assistant={null} size="md" />
        <RailTip name="Chat general" meta="Sin rol predefinido" />
      </button>

      <span className="hidden px-0.5 py-1 text-[8.5px] font-bold uppercase tracking-[0.12em] text-[var(--as-faint)] md:block">
        Roles
      </span>

      {assistants.map((assistant) => {
        const active = activeKey === assistant.id;
        return (
          <button
            key={assistant.id}
            type="button"
            onClick={() => onSelect(assistant)}
            disabled={disabled}
            className={cn('group as-rail-btn', active && 'is-active')}
            aria-label={assistant.name}
            aria-pressed={active}
          >
            {active && <span className="as-rail-marker" aria-hidden="true" />}
            <AssistantTile assistant={assistant} size="md" />
            {assistant.visibility === 'global' && (
              <span className="as-global-dot" title="Asistente global" aria-hidden="true" />
            )}
            <RailTip
              name={assistant.name}
              meta={`${assistant.visibility === 'global' ? 'Global' : 'Privado'} · temp ${assistant.temperature.toFixed(1)}`}
            />
          </button>
        );
      })}

      <button
        type="button"
        onClick={onManage}
        className="ml-auto grid h-10 w-10 shrink-0 place-items-center rounded-[14px] border border-dashed border-[var(--as-line-strong)] text-[var(--as-soft)] transition hover:border-[var(--as-accent)] hover:bg-[var(--as-surface)] hover:text-[var(--as-accent-strong)] md:ml-0 md:mt-auto"
        aria-label="Gestionar asistentes"
        title="Gestionar asistentes"
      >
        <Settings2 size={16} />
      </button>
    </aside>
  );
}
