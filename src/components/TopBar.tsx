import { useEffect, useRef, useState } from 'react';
import { ChevronDown, Download, Menu, PanelRight, SlidersHorizontal } from 'lucide-react';
import type { Assistant, Conversation, ModelInfo } from '../lib/types.ts';
import { AssistantTile } from './AssistantTile.tsx';
import { Select } from './ui.tsx';
import { cn } from '../lib/utils.ts';

interface Props {
  conversation: Conversation | null;
  models: ModelInfo[];
  model: string;
  canChangeModel?: boolean;
  defaultModel?: string;
  online: boolean;
  streaming: boolean;
  switchingModel?: boolean;
  sidebarCollapsed: boolean;
  onOpenSidebar: () => void;
  onModelChange: (model: string) => void;
  onRenameTitle: (title: string) => void;
  onOpenSettings: () => void;
  onExport: (format: 'md' | 'json') => void;
  /** 05 · selector compacto de asistente en la cabecera. */
  assistantSwitcher?: { assistant: Assistant | null; onOpen: () => void } | null;
  /** 06 · botón para plegar o abrir el panel lateral derecho. */
  panelToggle?: { open: boolean; onToggle: () => void } | null;
}

export default function TopBar({
  conversation,
  models,
  model,
  canChangeModel = true,
  defaultModel,
  online,
  streaming,
  switchingModel = false,
  sidebarCollapsed,
  onOpenSidebar,
  onModelChange,
  onRenameTitle,
  onOpenSettings,
  onExport,
  assistantSwitcher,
  panelToggle,
}: Props) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [exportOpen, setExportOpen] = useState(false);
  const exportRef = useRef<HTMLDivElement>(null);

  const title = conversation?.title || 'Nueva conversación';

  useEffect(() => {
    if (!exportOpen) return;
    const onClick = (event: MouseEvent) => {
      if (!exportRef.current?.contains(event.target as Node)) setExportOpen(false);
    };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, [exportOpen]);

  const startEditing = () => {
    if (!conversation) return;
    setDraft(conversation.title);
    setEditing(true);
  };

  const commit = () => {
    setEditing(false);
    const value = draft.trim();
    if (value && value !== conversation?.title) onRenameTitle(value);
  };

  return (
    <header className="sticky top-0 z-30 flex h-[52px] shrink-0 items-center gap-2 border-b border-line bg-canvas/85 px-2.5 backdrop-blur-md sm:px-4">
      <button
        type="button"
        onClick={onOpenSidebar}
        className={cn(
          'rounded-sm p-2 text-muted transition hover:bg-surface-2 hover:text-ink',
          !sidebarCollapsed && 'md:hidden',
        )}
        aria-label={sidebarCollapsed ? 'Mostrar historial' : 'Abrir historial'}
        title={sidebarCollapsed ? 'Mostrar historial' : 'Abrir historial'}
      >
        <Menu size={18} />
      </button>

      <span
        className={cn(
          'grid h-6 w-6 shrink-0 place-items-center rounded-md bg-white ring-1 ring-line',
          sidebarCollapsed ? 'md:grid' : 'md:hidden',
        )}
      >
        <img src="/brand/etecsa-mark.png" alt="ETECSA" className="h-4 w-4 object-contain" />
      </span>

      {editing ? (
        <input
          autoFocus
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === 'Enter') commit();
            if (event.key === 'Escape') setEditing(false);
          }}
          className="h-8 min-w-0 flex-1 rounded-sm border border-line bg-surface px-2 text-[13.5px] font-medium focus:outline-none"
          aria-label="Título de la conversación"
        />
      ) : (
        <button
          type="button"
          onClick={startEditing}
          disabled={!conversation}
          className={cn(
            'min-w-0 flex-1 truncate rounded-sm px-1.5 py-1 text-left text-[13.5px] font-medium transition',
            conversation ? 'hover:bg-surface-2' : 'text-faint',
          )}
          title={conversation ? 'Renombrar conversación' : undefined}
        >
          {title}
        </button>
      )}

      {assistantSwitcher && (
        <button
          type="button"
          onClick={assistantSwitcher.onOpen}
          className="as-switcher shrink-0"
          aria-label={`Asistente activo: ${assistantSwitcher.assistant?.name ?? 'Chat general'}. Abrir paleta de asistentes`}
          title="Cambiar de asistente (Ctrl / ⌘ + K)"
        >
          <AssistantTile assistant={assistantSwitcher.assistant} size="xs" />
          <span className="as-switcher-name hidden min-[430px]:inline">
            {assistantSwitcher.assistant?.name ?? 'Chat general'}
          </span>
          <ChevronDown size={13} className="shrink-0 text-[var(--as-faint)]" aria-hidden="true" />
        </button>
      )}

      {panelToggle && (
        <button
          type="button"
          onClick={panelToggle.onToggle}
          className={cn(
            'rounded-sm p-2 text-muted transition hover:bg-surface-2 hover:text-ink',
            panelToggle.open && 'bg-surface-2 text-ink',
          )}
          aria-label={
            panelToggle.open ? 'Ocultar panel de asistentes' : 'Mostrar panel de asistentes'
          }
          aria-pressed={panelToggle.open}
          title={panelToggle.open ? 'Ocultar panel de asistentes' : 'Mostrar panel de asistentes'}
        >
          <PanelRight size={16} />
        </button>
      )}

      <span
        className={cn(
          'hidden h-2 w-2 shrink-0 rounded-full sm:block',
          online ? 'bg-cyan' : 'bg-danger',
        )}
        title={online ? 'Ollama conectado' : 'Ollama sin conexión'}
      />

      {canChangeModel ? (
        <Select
          value={models.some((item) => item.name === model) ? model : (models[0]?.name ?? '')}
          onChange={(event) => onModelChange(event.target.value)}
          disabled={streaming || switchingModel || models.length === 0}
          className="h-8 w-[120px] shrink-0 text-[12.5px] min-[420px]:w-[170px] sm:w-[230px]"
          aria-label="Modelo"
          title="Modelo"
        >
          {models.length === 0 && <option value="">Sin modelos</option>}
          {models.map((item) => (
            <option key={item.name} value={item.name}>
              {item.name}
            </option>
          ))}
        </Select>
      ) : (
        <span
          className="h-8 max-w-[170px] shrink-0 truncate rounded-sm border border-line bg-surface px-2.5 py-1.5 text-[12.5px] text-muted sm:max-w-[230px]"
          title={`Modelo asignado: ${defaultModel || model}`}
          aria-label={`Modelo asignado: ${defaultModel || model}`}
        >
          {defaultModel || model || 'Sin modelo'}
        </span>
      )}

      <button
        type="button"
        onClick={onOpenSettings}
        disabled={!conversation}
        className="rounded-sm p-2 text-muted transition hover:bg-surface-2 hover:text-ink disabled:opacity-40"
        aria-label="Ajustes del modelo"
        title="Parámetros del modelo"
      >
        <SlidersHorizontal size={16} />
      </button>

      <div className="relative" ref={exportRef}>
        <button
          type="button"
          onClick={() => setExportOpen((value) => !value)}
          disabled={!conversation}
          className="rounded-sm p-2 text-muted transition hover:bg-surface-2 hover:text-ink disabled:opacity-40"
          aria-label="Exportar conversación"
          title="Exportar"
        >
          <Download size={16} />
        </button>
        {exportOpen && conversation && (
          <div className="anim-in absolute right-0 z-30 mt-1 w-40 overflow-hidden rounded-md border border-line bg-surface py-1 shadow-[var(--shadow-soft)]">
            {(['md', 'json'] as const).map((format) => (
              <button
                key={format}
                type="button"
                onClick={() => {
                  setExportOpen(false);
                  onExport(format);
                }}
                className="block w-full px-3 py-1.5 text-left text-[13px] text-ink-soft transition hover:bg-surface-2 hover:text-ink"
              >
                {format === 'md' ? 'Markdown (.md)' : 'JSON (.json)'}
              </button>
            ))}
          </div>
        )}
      </div>

      {switchingModel && (
        <span
          className="indeterminate-bar absolute inset-x-0 bottom-0 h-[2px]"
          role="progressbar"
          aria-label="Liberando el modelo anterior"
        />
      )}
    </header>
  );
}
