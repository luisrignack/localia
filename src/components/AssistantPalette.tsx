import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Search, Settings2 } from 'lucide-react';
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

/** Idea 05: paleta centrada de asistentes, invocable desde la cabecera o con Ctrl/Cmd + K. */
export default function AssistantPalette({
  open,
  assistants,
  activeKey,
  disabled,
  onSelect,
  onManage,
  onClose,
}: Props) {
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    const timer = window.setTimeout(() => inputRef.current?.focus(), 20);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    document.addEventListener('keydown', onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = previous;
    };
  }, [open, onClose]);

  const q = query.trim().toLowerCase();
  const showGeneral =
    !q || 'chat general'.includes(q) || 'preguntas libres sin rol predefinido'.includes(q);
  const filtered = useMemo(() => {
    if (!q) return assistants;
    return assistants.filter(
      (assistant) =>
        assistant.name.toLowerCase().includes(q) || assistant.description.toLowerCase().includes(q),
    );
  }, [assistants, q]);

  if (!open) return null;

  const pick = (assistant: Assistant | null) => {
    onSelect(assistant);
    onClose();
  };

  return createPortal(
    <div
      className="as-palette-layer"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div role="dialog" aria-modal="true" aria-label="Elegir asistente" className="as-palette">
        <div className="as-palette-search">
          <Search size={16} className="shrink-0" aria-hidden="true" />
          <input
            ref={inputRef}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Buscar un asistente por nombre o rol…"
            aria-label="Buscar asistente"
          />
          <span className="as-kbd hidden sm:inline">Esc</span>
        </div>

        <div className="flex items-center justify-between px-1 pb-2 pt-3.5">
          <span className="text-[10.5px] font-bold uppercase tracking-[0.09em] text-[var(--as-faint)]">
            {q ? 'Resultados' : 'Elige con quién trabajar'}
          </span>
          <button
            type="button"
            onClick={() => {
              onClose();
              onManage();
            }}
            className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold text-[var(--as-accent-strong)] transition hover:underline"
          >
            <Settings2 size={13} aria-hidden="true" />
            Gestionar asistentes
          </button>
        </div>

        <div className="as-palette-grid">
          {showGeneral && (
            <button
              type="button"
              onClick={() => pick(null)}
              disabled={disabled}
              className={cn('as-palette-item is-general', activeKey === 'general' && 'is-active')}
              aria-pressed={activeKey === 'general'}
            >
              <AssistantTile assistant={null} size="sm" />
              <span className="min-w-0 flex-1">
                <span className="block text-[12.5px] font-semibold text-[var(--as-ink)]">
                  Chat general
                </span>
                <span className="mt-0.5 line-clamp-2 block text-[10.5px] leading-[1.35] text-[var(--as-soft)]">
                  Preguntas libres, sin rol ni instrucciones predefinidas.
                </span>
              </span>
              <span className="as-check" aria-hidden="true">
                <Check size={12} />
              </span>
            </button>
          )}

          {filtered.map((assistant) => {
            const active = activeKey === assistant.id;
            return (
              <button
                key={assistant.id}
                type="button"
                onClick={() => pick(assistant)}
                disabled={disabled}
                className={cn('as-palette-item', active && 'is-active')}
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
                  <span className="mt-0.5 line-clamp-2 block text-[10.5px] leading-[1.35] text-[var(--as-soft)]">
                    {assistant.description || 'Asistente personalizado listo para ayudarte.'}
                  </span>
                </span>
                <span className="as-check" aria-hidden="true">
                  <Check size={12} />
                </span>
              </button>
            );
          })}
        </div>

        {!showGeneral && filtered.length === 0 && (
          <p className="px-2 py-8 text-center text-[12.5px] text-[var(--as-faint)]">
            Ningún asistente coincide con «{query.trim()}».
          </p>
        )}

        <div className="flex items-center gap-2 px-1 pb-0.5 pt-3 text-[10.5px] text-[var(--as-faint)]">
          <span className="as-kbd">Ctrl / ⌘ + K</span>
          <span>Abrir esta paleta</span>
          <span className="flex-1" />
          <span className="hidden sm:inline">Clic para elegir un rol</span>
        </div>
      </div>
    </div>,
    document.body,
  );
}
