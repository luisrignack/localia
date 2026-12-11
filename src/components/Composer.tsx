import { useEffect, useRef, type KeyboardEvent } from 'react';
import { ArrowUp, Square } from 'lucide-react';
import { cn } from '../lib/utils.ts';

interface Props {
  value: string;
  onChange: (value: string) => void;
  onSend: () => void;
  onStop: () => void;
  streaming: boolean;
  disabled?: boolean;
  placeholder?: string;
  hint?: string;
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

  return (
    <div className="mx-auto w-full max-w-3xl px-3 pb-3 sm:px-6 sm:pb-5">
      <div
        className={cn(
          'flex items-end gap-2 rounded-[18px] border border-line bg-surface p-2 pl-3.5 shadow-[var(--shadow-soft)]',
          'transition focus-within:border-line-strong',
          disabled && 'opacity-60'
        )}
      >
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
            aria-label="Enviar mensaje"
            title="Enviar (Enter)"
          >
            <ArrowUp size={17} strokeWidth={2.4} />
          </button>
        )}
      </div>

      <div className="mt-1.5 flex items-center justify-between px-1 text-[11px] text-faint">
        <span>{hint}</span>
        <span className="hidden sm:inline">Enter envía · Shift+Enter salto de línea</span>
      </div>
    </div>
  );
}
