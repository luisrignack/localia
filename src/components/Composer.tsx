import { useEffect, useRef, type KeyboardEvent } from 'react';
import { ArrowUp, FileText, Presentation, Square, X } from 'lucide-react';
import { cn } from '../lib/utils.ts';

export type DocumentMode = 'docx' | 'pptx' | null;

interface Props {
  value: string;
  onChange: (value: string) => void;
  onSend: () => void;
  onStop: () => void;
  streaming: boolean;
  disabled?: boolean;
  placeholder?: string;
  hint?: string;
  documentMode: DocumentMode;
  onDocumentModeChange: (mode: DocumentMode) => void;
}

function ModeButton({
  active,
  disabled,
  icon,
  label,
  onClick,
}: {
  active: boolean;
  disabled: boolean;
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-pressed={active}
      className={cn(
        'inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[11.5px] font-medium transition',
        active
          ? 'border-accent/40 bg-accent-soft text-accent'
          : 'border-transparent text-muted hover:border-cyan/50 hover:bg-accent-soft hover:text-accent',
        disabled && 'cursor-not-allowed opacity-40'
      )}
      title={active ? `Desactivar ${label}` : `Generar un archivo de ${label}`}
    >
      {icon}
      <span className="hidden sm:inline">{label}</span>
    </button>
  );
}

export default function Composer({
  value,
  onChange,
  onSend,
  onStop,
  streaming,
  disabled,
  placeholder = 'Escribe tu mensaje…',
  hint,
  documentMode,
  onDocumentModeChange,
}: Props) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
  }, [value]);

  useEffect(() => {
    if (!streaming) textareaRef.current?.focus();
  }, [streaming]);

  const submit = () => {
    if (!value.trim() || streaming || disabled) return;
    onSend();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      submit();
    }
    if (event.key === 'Escape' && streaming) {
      event.preventDefault();
      onStop();
    }
  };

  const toggle = (mode: Exclude<DocumentMode, null>) => {
    onDocumentModeChange(documentMode === mode ? null : mode);
    textareaRef.current?.focus();
  };

  const modeLabel = documentMode === 'docx' ? 'Word' : documentMode === 'pptx' ? 'PowerPoint' : null;

  return (
    <div className="mx-auto w-full max-w-3xl px-3 pb-3 sm:px-6 sm:pb-5">
      <div
        className={cn(
          'rounded-[18px] border border-line bg-surface p-2 shadow-[var(--shadow-soft)]',
          'transition focus-within:border-cyan focus-within:ring-2 focus-within:ring-cyan/20',
          disabled && 'opacity-60'
        )}
      >
        <div className="flex items-center gap-1 px-1 pb-1.5">
          <ModeButton
            active={documentMode === 'docx'}
            disabled={streaming || Boolean(disabled)}
            icon={<FileText size={13} />}
            label="Word"
            onClick={() => toggle('docx')}
          />
          <ModeButton
            active={documentMode === 'pptx'}
            disabled={streaming || Boolean(disabled)}
            icon={<Presentation size={13} />}
            label="PowerPoint"
            onClick={() => toggle('pptx')}
          />
          {modeLabel && (
            <button
              type="button"
              onClick={() => onDocumentModeChange(null)}
              className="ml-auto inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[11px] text-faint transition hover:text-ink"
              title="Quitar el formato de documento"
            >
              <X size={11} />
              Quitar
            </button>
          )}
        </div>

        <div className="flex items-end gap-2 pl-2.5">
          <textarea
            ref={textareaRef}
            value={value}
            onChange={(event) => onChange(event.target.value)}
            onKeyDown={onKeyDown}
            placeholder={placeholder}
            rows={1}
            disabled={disabled}
            className="max-h-[200px] flex-1 resize-none bg-transparent py-2 text-[14.5px] leading-relaxed text-ink placeholder:text-faint focus:outline-none"
            aria-label="Mensaje"
          />

          {streaming ? (
            <button
              type="button"
              onClick={onStop}
              className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-line bg-surface-2 text-ink transition hover:bg-surface-3"
              aria-label="Detener respuesta"
              title="Detener (Esc)"
            >
              <Square size={13} fill="currentColor" />
            </button>
          ) : (
            <button
              type="button"
              onClick={submit}
              disabled={!value.trim() || disabled}
              className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-accent text-on-accent transition hover:bg-accent-hover disabled:bg-surface-3 disabled:text-faint"
              aria-label={modeLabel ? `Generar documento de ${modeLabel}` : 'Enviar mensaje'}
              title={modeLabel ? `Generar documento de ${modeLabel} (Enter)` : 'Enviar (Enter)'}
            >
              <ArrowUp size={17} strokeWidth={2.4} />
            </button>
          )}
        </div>
      </div>

      <div className="mt-1.5 flex items-center justify-between px-1 text-[11px] text-faint">
        <span>
          {modeLabel ? (
            <span className="text-accent">
              La próxima respuesta se guardará como documento de {modeLabel}.
            </span>
          ) : (
            hint
          )}
        </span>
        <span className="hidden sm:inline">Enter envía · Shift+Enter salto de línea</span>
      </div>
    </div>
  );
}
