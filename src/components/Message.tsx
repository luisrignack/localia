import { useState } from 'react';
import { Check, Copy, Download, FileText, Presentation, RotateCcw, Square } from 'lucide-react';
import type { DocumentMeta, Message } from '../lib/types.ts';
import { copyText } from '../lib/utils.ts';
import { formatBytes, formatClock, tokensPerSecond } from '../lib/format.ts';
import { useToast } from '../lib/toast.tsx';
import Markdown from './Markdown.tsx';
import Thinking from './Thinking.tsx';

export function Avatar({ size = 26 }: { size?: number }) {
  return (
    <span
      className="grid shrink-0 place-items-center rounded-[7px] bg-accent font-semibold text-on-accent"
      style={{ width: size, height: size, fontSize: Math.round(size * 0.46) }}
      aria-hidden="true"
    >
      L
    </span>
  );
}

function CopyButton({ text, label = 'Copiar' }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  const { push } = useToast();

  const onClick = async () => {
    const ok = await copyText(text);
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } else {
      push('No se pudo copiar al portapapeles', 'error');
    }
  };

  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex items-center gap-1.5 rounded-sm px-1.5 py-1 text-[12px] text-muted transition hover:bg-surface-2 hover:text-ink"
      aria-label={label}
      title={label}
    >
      {copied ? <Check size={13} className="text-ok" /> : <Copy size={13} />}
      <span className="hidden sm:inline">{copied ? 'Copiado' : label}</span>
    </button>
  );
}

function DocumentCard({ document }: { document: DocumentMeta }) {
  const isWord = document.kind === 'docx';
  const label = isWord ? 'Documento de Word' : 'Presentación de PowerPoint';

  return (
    <div className="mt-3 flex items-center gap-3 rounded-xl border border-line bg-surface p-3">
      <span
        className={
          isWord
            ? 'grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-[#2B579A]/10 text-[#2B579A]'
            : 'grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-[#C43E1C]/10 text-[#C43E1C]'
        }
        aria-hidden="true"
      >
        {isWord ? <FileText size={20} /> : <Presentation size={20} />}
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-[13px] font-medium text-ink" title={document.filename}>
          {document.filename}
        </p>
        <p className="text-[11.5px] text-faint">
          {label} · {formatBytes(document.bytes)}
        </p>
      </div>
      <a
        href={document.url}
        download={document.filename}
        className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-line bg-surface px-2.5 py-1.5 text-[12px] font-medium text-ink transition hover:border-line-strong hover:bg-surface-2"
      >
        <Download size={13} />
        <span className="hidden sm:inline">Descargar</span>
      </a>
    </div>
  );
}

export function UserMessageItem({ message }: { message: Message }) {
  return (
    <div className="anim-in flex justify-end py-3">
      <div className="max-w-[85%] whitespace-pre-wrap break-words rounded-[16px] rounded-br-[6px] border border-line bg-surface-2 px-4 py-2.5 text-[14.5px] text-ink">
        {message.content}
      </div>
    </div>
  );
}

interface AssistantProps {
  message: Message;
  isLast: boolean;
  onRegenerate?: () => void;
  busy?: boolean;
}

export function AssistantMessageItem({ message, isLast, onRegenerate, busy }: AssistantProps) {
  const stats = message.stats;
  const tps = stats ? tokensPerSecond(stats) : '';
  const tokens = stats?.evalCount ? `${stats.evalCount} tok` : '';

  return (
    <div className="anim-in group py-3">
      <div className="mb-1.5 flex items-center gap-2">
        <Avatar />
        <span className="text-[12.5px] font-medium text-ink-soft">{message.model ?? 'Modelo'}</span>
        <span className="text-[11.5px] text-faint">{formatClock(message.createdAt)}</span>
        {message.stopped && (
          <span className="inline-flex items-center gap-1 rounded-full border border-line px-2 py-0.5 text-[10.5px] uppercase tracking-wide text-faint">
            <Square size={7} /> detenido
          </span>
        )}
      </div>

      <div className="pl-[34px]">
        {message.thinking.trim() && <Thinking text={message.thinking} streaming={false} />}
        <Markdown content={message.content} />
        {message.document && <DocumentCard document={message.document} />}

        <div className="mt-1.5 flex items-center gap-1 text-muted">
          <CopyButton text={message.content} />
          {isLast && onRegenerate && (
            <button
              type="button"
              onClick={onRegenerate}
              disabled={busy}
              className="inline-flex items-center gap-1.5 rounded-sm px-1.5 py-1 text-[12px] text-muted transition hover:bg-surface-2 hover:text-ink disabled:opacity-40"
              title="Regenerar respuesta"
            >
              <RotateCcw size={13} />
              <span className="hidden sm:inline">Regenerar</span>
            </button>
          )}
          {(tokens || tps) && (
            <span className="ml-1 text-[11.5px] text-faint">
              {[tokens, tps].filter(Boolean).join(' · ')}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

export function LiveAssistantMessage({
  content,
  thinking,
  model,
  streaming,
}: {
  content: string;
  thinking: string;
  model: string;
  streaming: boolean;
}) {
  return (
    <div className="anim-in py-3">
      <div className="mb-1.5 flex items-center gap-2">
        <Avatar />
        <span className="text-[12.5px] font-medium text-ink-soft">{model}</span>
      </div>

      <div className="pl-[34px]">
        <Thinking text={thinking} streaming={streaming && !content} />

        {content ? (
          <div className="relative">
            <Markdown content={content} />
            {streaming && <span className="cursor-blink" aria-hidden="true" />}
          </div>
        ) : (
          streaming && (
            <div className="flex h-6 items-center gap-1.5 text-[13px] text-muted">
              <span className="thinking-dots inline-flex gap-0.5">
                <span>·</span>
                <span>·</span>
                <span>·</span>
              </span>
              <span>pensando</span>
            </div>
          )
        )}
      </div>
    </div>
  );
}
