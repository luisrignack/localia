import { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';

interface Props {
  text: string;
  streaming: boolean;
}

export default function Thinking({ text, streaming }: Props) {
  const [open, setOpen] = useState(false);
  const bodyRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open || !streaming) return;
    const el = bodyRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [text, open, streaming]);

  if (!text.trim()) return null;

  return (
    <div className="mb-2.5">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        className="group inline-flex items-center gap-1.5 rounded-sm py-1 pr-2 text-[12.5px] text-muted transition hover:text-ink-soft"
      >
        {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
        <span>{streaming ? 'Razonando' : 'Razonamiento'}</span>
        {streaming && (
          <span className="thinking-dots inline-flex gap-0.5" aria-hidden="true">
            <span>·</span>
            <span>·</span>
            <span>·</span>
          </span>
        )}
        {!streaming && (
          <span className="text-faint">· {text.length.toLocaleString('es-ES')} caracteres</span>
        )}
      </button>

      {open && (
        <div
          ref={bodyRef}
          className="mt-1 max-h-72 overflow-y-auto whitespace-pre-wrap border-l-2 border-line pl-3.5 pr-2 py-1 font-mono text-[12.5px] leading-relaxed text-muted"
        >
          {text}
        </div>
      )}
    </div>
  );
}
