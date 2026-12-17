import { useMemo, useState } from 'react';
import { ArrowRight, Plus, Search, Settings2, X } from 'lucide-react';
import type { Assistant } from '../lib/types.ts';
import { cn } from '../lib/utils.ts';
import { AssistantTile } from './AssistantTile.tsx';

interface Props {
  open: boolean;
  assistants: Assistant[];
  activeKey: string | null;
  disabled?: boolean;
  onSelect: (assistant: Assistant | null) => void;
  onManage: () => void;
  onClose: () => void;
}

/** Idea 06: panel lateral derecho plegable con tarjetas descriptivas. */
export default function AssistantPanel({
  open,
  assistants,
  activeKey,
  disabled,
  onSelect,
  onManage,
  onClose,
}: Props) {
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return assistants;
    return assistants.filter(
      (assistant) =>
        assistant.name.toLowerCase().includes(q) || assistant.description.toLowerCase().includes(q),
    );
  }, [assistants, query]);

  if (!open) return null;

  const select = (assistant: Assistant | null) => {
    onSelect(assistant);
    if (window.matchMedia('(max-width: 1023px)').matches) onClose();
  };

  return (
    <>
      <div
        className="fixed inset-x-0 bottom-0 top-[52px] z-40 bg-black/35 backdrop-blur-[1px] lg:hidden"
        onClick={onClose}
        aria-hidden="true"
      />
      <aside
        className="as-panel fixed bottom-0 right-0 top-[52px] z-50 flex w-[300px] max-w-[86vw] flex-col border-l shadow-[-24px_0_50px_-30px_rgb(65_33_12/0.55)] lg:static lg:z-auto lg:h-full lg:w-[306px] lg:max-w-none lg:shadow-none"
        aria-label="Panel de asistentes"
      >
        <div className="flex items-start gap-2 px-3 pb-2 pl-4 pt-3.5">
          <div className="min-w-0 flex-1">
            <h2 className="text-[13.5px] font-semibold tracking-[-0.01em] text-[var(--as-ink)]">
              Asistentes
            </h2>
            <p className="mt-0.5 text-[11px] leading-snug text-[var(--as-soft)]">
              Elige un rol para tu próxima conversación.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="grid h-7 w-7 shrink-0 place-items-center rounded-lg text-[var(--as-soft)] transition hover:bg-[var(--as-surface-2)] hover:text-[var(--as-ink)]"
            aria-label="Cerrar panel de asistentes"
            title="Cerrar panel"
          >
            <X size={15} />
          </button>
        </div>

        <div className="flex items-center gap-2 px-3.5 pb-2.5">
          <div className="as-panel-search flex-1">
            <Search size={13} className="shrink-0" aria-hidden="true" />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Filtrar asistentes"
              aria-label="Filtrar asistentes"
            />
          </div>
          <button
            type="button"
            onClick={onManage}
            className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-[var(--as-soft)] transition hover:bg-[var(--as-surface-2)] hover:text-[var(--as-ink)]"
            aria-label="Gestionar asistentes"
            title="Gestionar asistentes"
          >
            <Settings2 size={15} />
          </button>
        </div>

        <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-3 pb-2.5">
          {(!query.trim() || 'chat general'.includes(query.trim().toLowerCase())) && (
            <button
              type="button"
              onClick={() => select(null)}
              disabled={disabled}
              className={cn('as-panel-item is-general', activeKey === 'general' && 'is-active')}
              aria-pressed={activeKey === 'general'}
            >
              <AssistantTile assistant={null} size="sm" />
              <span className="min-w-0 flex-1">
                <span className="block text-[12.5px] font-semibold text-[var(--as-ink)]">
                  Chat general
                </span>
                <span className="block truncate text-[10.5px] text-[var(--as-soft)]">
                  Preguntas libres, sin rol predefinido.
                </span>
              </span>
              <ArrowRight
                size={14}
                className="shrink-0 text-[var(--as-faint)]"
                aria-hidden="true"
              />
            </button>
          )}

          {!query.trim() && (
            <div className="flex items-center gap-2 px-1 pt-1 text-[9.5px] font-bold uppercase tracking-[0.09em] text-[var(--as-faint)]">
              Roles disponibles
              <span className="h-px flex-1 bg-[var(--as-line)]" aria-hidden="true" />
            </div>
          )}

          {filtered.map((assistant) => {
            const active = activeKey === assistant.id;
            return (
              <button
                key={assistant.id}
                type="button"
                onClick={() => select(assistant)}
                disabled={disabled}
                className={cn('as-panel-item', active && 'is-active')}
                aria-pressed={active}
              >
                <AssistantTile assistant={assistant} size="md" />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5 text-[12.5px] font-semibold text-[var(--as-ink)]">
                    <span className="truncate">{assistant.name}</span>
                    {assistant.visibility === 'global' && (
                      <span className="as-badge-global">Global</span>
                    )}
                  </span>
                  <span className="mt-0.5 line-clamp-2 block text-[10.5px] leading-[1.38] text-[var(--as-soft)]">
                    {assistant.description || 'Asistente personalizado listo para ayudarte.'}
                  </span>
                </span>
                <ArrowRight
                  size={14}
                  className="shrink-0 text-[var(--as-faint)]"
                  aria-hidden="true"
                />
              </button>
            );
          })}

          {filtered.length === 0 && query.trim() && (
            <p className="px-2 py-6 text-center text-[12px] text-[var(--as-faint)]">
              Ningún asistente coincide con «{query.trim()}».
            </p>
          )}
        </div>

        <div className="border-t border-[var(--as-line)] px-3 pb-3 pt-2.5">
          <button type="button" onClick={onManage} className="as-panel-create">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[var(--as-cream)] text-[var(--as-accent-strong)]">
              <Plus size={16} aria-hidden="true" />
            </span>
            <span className="min-w-0">
              <strong className="block text-[12px] font-semibold text-[var(--as-ink)]">
                Crear un asistente
              </strong>
              <small className="block text-[10.5px] text-[var(--as-soft)]">
                Plantilla propia con su rol y ajustes
              </small>
            </span>
          </button>
          <p className="mx-0.5 mt-2 text-[10px] leading-snug text-[var(--as-faint)]">
            Los globales solo los edita un administrador. Tus asistentes privados solo los ves tú.
          </p>
        </div>
      </aside>
    </>
  );
}
