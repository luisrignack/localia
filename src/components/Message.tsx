import { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  FileSpreadsheet,
  FileText,
  Loader2,
  Paperclip,
  Presentation,
  RotateCcw,
  Square,
} from 'lucide-react';
import type { DocumentMeta, Message } from '../lib/types.ts';
import { copyText } from '../lib/utils.ts';
import { formatBytes, formatClock, tokensPerSecond } from '../lib/format.ts';
import { useToast } from '../lib/toast.tsx';
import Markdown from './Markdown.tsx';
import Thinking from './Thinking.tsx';

export function Avatar({ size = 26 }: { size?: number }) {
  const inner = Math.round(size * 0.72);
  return (
    <span
      className="grid shrink-0 place-items-center rounded-[7px] bg-accent-soft"
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <img
        src="/brand/etecsa-mark.png"
        alt=""
        className="object-contain dark:hidden"
        style={{ width: inner, height: inner }}
      />
      <img
        src="/brand/etecsa-mark-dark.png"
        alt=""
        className="hidden object-contain dark:block"
        style={{ width: inner, height: inner }}
      />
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
  const files = message.attachments ?? [];
  const images = files.filter((file) => (file.kind === 'png' || file.kind === 'jpg' || file.kind === 'webp' || file.kind === 'gif') && file.url);
  const docs = files.filter((file) => !images.includes(file));

  return (
    <div className="anim-in flex justify-end py-3">
      <div className="max-w-[85%] whitespace-pre-wrap break-words rounded-[16px] rounded-br-[6px] border border-line bg-surface-2 px-4 py-2.5 text-[14.5px] text-ink">
        {images.length > 0 && (
          <div className="mb-2 flex flex-wrap gap-2">
            {images.map((file) => (
              <a key={file.id} href={file.url!} target="_blank" rel="noreferrer" title={file.filename}>
                <img src={file.url!} alt={file.filename} className="max-h-64 max-w-full rounded-lg object-contain" />
              </a>
            ))}
          </div>
        )}
        {message.content}
        {docs.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1.5 border-t border-line pt-2">
            {docs.map((file) => (
              <span
                key={file.id}
                className="inline-flex max-w-[230px] items-center gap-1.5 rounded-md border border-line bg-surface px-2 py-1 text-[11.5px] font-normal text-muted"
                title={`${file.filename} · ${formatBytes(file.bytes)}`}
              >
                <span className="text-faint" aria-hidden="true">
                  {file.kind === 'xlsx' ? <FileSpreadsheet size={12} /> : <Paperclip size={12} />}
                </span>
                <span className="truncate">{file.filename}</span>
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

interface AssistantProps {
  message: Message;
  isLast: boolean;
  onRegenerate?: () => void;
  busy?: boolean;
  onConvert?: (message: Message, kind: 'docx' | 'pptx') => Promise<void>;
}

function ConvertButton({
  kind,
  active,
  disabled,
  onConvert,
}: {
  kind: 'docx' | 'pptx';
  active: boolean;
  disabled: boolean;
  onConvert: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const label = kind === 'docx' ? 'Word' : 'PowerPoint';
  const Icon = kind === 'docx' ? FileText : Presentation;

  const onClick = async () => {
    setBusy(true);
    try {
      await onConvert();
    } finally {
      setBusy(false);
    }
  };

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled || busy}
      className={
        active
          ? 'inline-flex items-center gap-1.5 rounded-sm px-1.5 py-1 text-[12px] text-accent transition hover:bg-accent-soft disabled:opacity-40'
          : 'inline-flex items-center gap-1.5 rounded-sm px-1.5 py-1 text-[12px] text-muted transition hover:bg-surface-2 hover:text-ink disabled:opacity-40'
      }
      title={active ? `Descargar ${label}` : `Convertir esta respuesta en ${label}`}
    >
      {busy ? <Loader2 size={13} className="animate-spin" /> : <Icon size={13} />}
      <span className="hidden sm:inline">{label}</span>
    </button>
  );
}

export function AssistantMessageItem({ message, isLast, onRegenerate, busy, onConvert }: AssistantProps) {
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
          {onConvert && message.content.trim() && (
            <>
              <span className="mx-0.5 h-3.5 w-px bg-line" aria-hidden="true" />
              <ConvertButton
                kind="docx"
                active={message.document?.kind === 'docx'}
                disabled={Boolean(busy)}
                onConvert={() => onConvert(message, 'docx')}
              />
              <ConvertButton
                kind="pptx"
                active={message.document?.kind === 'pptx'}
                disabled={Boolean(busy)}
                onConvert={() => onConvert(message, 'pptx')}
              />
            </>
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
  // El primer token puede tardar si el modelo aún se está cargando en memoria.
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!streaming || content || thinking) {
      setSlow(false);
      return;
    }
    const timer = window.setTimeout(() => setSlow(true), 45_000);
    return () => window.clearTimeout(timer);
  }, [streaming, content, thinking]);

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
              <span>
                {slow ? 'el modelo se está cargando, puede tardar un minuto' : 'pensando'}
              </span>
            </div>
          )
        )}
      </div>
    </div>
  );
}
