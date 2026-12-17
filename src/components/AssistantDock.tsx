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

/** Idea 04: dock flotante de cristal cálido suspendido sobre el compositor. */
export default function AssistantDock({
  assistants,
  activeKey,
  disabled,
  onSelect,
  onManage,
}: Props) {
  return (
    <div className="flex w-full shrink-0 overflow-x-auto px-3 pt-2 sm:px-6">
      <div className="as-dock mx-auto" role="toolbar" aria-label="Cambiar de asistente">
        <span className="hidden select-none pl-2 pr-1 text-[9.5px] font-bold uppercase tracking-[0.1em] text-[var(--as-faint)] sm:inline">
          Asistentes
        </span>

        <button
          type="button"
          onClick={() => onSelect(null)}
          disabled={disabled}
          className={cn('group as-dock-btn', activeKey === 'general' && 'is-active')}
          aria-label="Chat general"
          aria-pressed={activeKey === 'general'}
        >
          <AssistantTile assistant={null} size="sm" />
          <span className="as-tooltip" role="tooltip">
            Chat general
          </span>
        </button>

        {assistants.map((assistant) => {
          const active = activeKey === assistant.id;
          return (
            <button
              key={assistant.id}
              type="button"
              onClick={() => onSelect(assistant)}
              disabled={disabled}
              className={cn('group as-dock-btn', active && 'is-active')}
              aria-label={assistant.name}
              aria-pressed={active}
            >
              <AssistantTile assistant={assistant} size="sm" />
              <span className="as-tooltip" role="tooltip">
                {assistant.name}
                <small>
                  {assistant.visibility === 'global' ? 'Global' : 'Privado'} · temp{' '}
                  {assistant.temperature.toFixed(1)}
                </small>
              </span>
            </button>
          );
        })}

        <span className="mx-1 h-6 w-px shrink-0 bg-[var(--as-line)]" aria-hidden="true" />
        <button
          type="button"
          onClick={onManage}
          className="as-dock-manage"
          aria-label="Gestionar asistentes"
          title="Gestionar asistentes"
        >
          <Settings2 size={16} />
        </button>
      </div>
    </div>
  );
}
