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

/** Idea 07: cinta horizontal cálida con chips, justo encima del compositor. */
export default function AssistantStrip({
  assistants,
  activeKey,
  disabled,
  onSelect,
  onManage,
}: Props) {
  return (
    <div className="mb-2 w-full">
      <div className="mb-1.5 flex items-center gap-2 px-1 text-[10px] font-bold uppercase tracking-[0.09em] text-[var(--as-faint)]">
        <span>Asistente para este mensaje</span>
        <span className="h-px flex-1 bg-[var(--as-line)]" aria-hidden="true" />
        <span className="hidden text-[10.5px] font-medium normal-case tracking-normal text-[var(--as-faint)] sm:inline">
          Cambia de rol sin salir del chat
        </span>
      </div>

      <div className="as-strip" role="toolbar" aria-label="Elegir asistente">
        <button
          type="button"
          onClick={() => onSelect(null)}
          disabled={disabled}
          className={cn('as-strip-btn', activeKey === 'general' && 'is-active')}
          aria-pressed={activeKey === 'general'}
        >
          <AssistantTile assistant={null} size="sm" />
          Chat general
        </button>

        {assistants.map((assistant) => {
          const active = activeKey === assistant.id;
          return (
            <button
              key={assistant.id}
              type="button"
              onClick={() => onSelect(assistant)}
              disabled={disabled}
              className={cn('as-strip-btn', active && 'is-active')}
              aria-pressed={active}
              title={assistant.name}
            >
              <AssistantTile assistant={assistant} size="sm" />
              {assistant.name}
            </button>
          );
        })}

        <span className="as-strip-sep" aria-hidden="true" />
        <button
          type="button"
          onClick={onManage}
          className="as-strip-manage"
          aria-label="Gestionar asistentes"
          title="Gestionar asistentes"
        >
          <Settings2 size={15} />
        </button>
      </div>
    </div>
  );
}
