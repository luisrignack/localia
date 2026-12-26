import { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  FileSpreadsheet,
  FileText,
  Loader2,
  Paperclip,
  Pencil,
  Presentation,
  RotateCcw,
  Square,
} from 'lucide-react';
import type { DocumentMeta, Message, ModelStatus } from '../lib/types.ts';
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

export function UserMessageItem({
  message,
  onEdit,
  busy,
}: {
  message: Message;
  onEdit?: (message: Message, content: string) => Promise<void>;
  busy?: boolean;
}) {
  const files = message.attachments ?? [];
  const images = files.filter(
    (file) =>
      (file.kind === 'png' || file.kind === 'jpg' || file.kind === 'webp' || file.kind === 'gif') &&
      file.url,
  );
  const docs = files.filter((file) => !images.includes(file));
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(message.content);
  const [saving, setSaving] = useState(false);
  const editable = Boolean(onEdit) && !busy && !message.id.startsWith('temp-');

  const save = async () => {
    if (!onEdit || !draft.trim()) return;
    setSaving(true);
    try {
      await onEdit(message, draft.trim());
      setEditing(false);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="anim-in group flex flex-col items-end py-3">
      <div className="w-full max-w-[85%] rounded-[16px] rounded-br-[6px] border border-line bg-surface-2 px-4 py-2.5 text-[14.5px] text-ink">
        {editing ? (
          <div className="space-y-2">
            <textarea
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              rows={Math.min(10, Math.max(2, draft.split('\n').length))}
              className="w-full resize-y rounded-md border border-line bg-surface px-2.5 py-2 text-[14px] focus:border-cyan focus:ring-2 focus:ring-cyan/20 focus:outline-none"
              aria-label="Editar mensaje"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setDraft(message.content);
                  setEditing(false);
                }}
                disabled={saving}
                className="rounded-md border border-line px-2.5 py-1 text-[12px] text-muted transition hover:bg-surface hover:text-ink disabled:opacity-40"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={save}
                disabled={saving || !draft.trim()}
                className="rounded-md bg-accent px-2.5 py-1 text-[12px] font-medium text-white transition hover:opacity-90 disabled:opacity-40"
              >
                {saving ? 'Guardando…' : 'Guardar y regenerar'}
              </button>
            </div>
          </div>
        ) : (
          <div className="whitespace-pre-wrap break-words">
            {images.length > 0 && (
              <div className="mb-2 flex flex-wrap gap-2">
                {images.map((file) => (
                  <a
                    key={file.id}
                    href={file.url!}
                    target="_blank"
                    rel="noreferrer"
                    title={file.filename}
                  >
                    <img
                      src={file.url!}
                      alt={file.filename}
                      className="max-h-64 max-w-full rounded-lg object-contain"
                    />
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
                      {file.kind === 'xlsx' ? (
                        <FileSpreadsheet size={12} />
                      ) : (
                        <Paperclip size={12} />
                      )}
                    </span>
                    <span className="truncate">{file.filename}</span>
                  </span>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
      {editable && !editing && (
        <button
          type="button"
          onClick={() => {
            setDraft(message.content);
            setEditing(true);
          }}
          className="mt-1 inline-flex items-center gap-1 rounded-sm px-1.5 py-1 text-[12px] text-muted opacity-0 transition group-hover:opacity-100 hover:bg-surface-2 hover:text-ink focus:opacity-100"
          title="Editar mensaje y regenerar la respuesta"
          aria-label="Editar mensaje"
        >
          <Pencil size={12} />
          <span className="hidden sm:inline">Editar</span>
        </button>
      )}
    </div>
  );
}

interface AssistantProps {
  message: Message;
  isLast: boolean;
  onRegenerate?: () => void;
  busy?: boolean;
  sources?: string[];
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

export function AssistantMessageItem({
  message,
  isLast,
  onRegenerate,
  busy,
  sources,
  onConvert,
}: AssistantProps) {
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
        {sources && sources.length > 0 && (
          <div
            className="mt-2 flex flex-wrap items-center gap-1.5"
            aria-label="Fuentes citadas"
            title="Documentos adjuntos citados en la respuesta"
          >
            <span className="text-[11px] font-medium uppercase tracking-wide text-faint">
              Fuentes
            </span>
            {sources.map((source) => (
              <span
                key={source}
                className="inline-flex max-w-[240px] items-center gap-1 rounded-full border border-line bg-surface px-2 py-0.5 text-[11px] text-muted"
              >
                <Paperclip size={10} aria-hidden="true" />
                <span className="truncate">{source}</span>
              </span>
            ))}
          </div>
        )}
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

function modelPhase(status: ModelStatus | null, slow: boolean, model: string) {
  if (status) {
    if (status.phase === 'waiting') {
      return {
        title: 'Liberando',
        detail: status.blocking
          ? `Esperando a que termine ${status.blocking}…`
          : 'Esperando a que termine la generación en curso…',
        busy: true,
      };
    }
    if (status.phase === 'unloading') {
      return {
        title: 'Liberando',
        detail: status.releasing
          ? `Liberando ${status.releasing} de la memoria…`
          : 'Liberando el modelo anterior de la memoria…',
        busy: true,
      };
    }
    if (status.phase === 'loading') {
      return {
        title: 'Cargando',
        detail: `Cargando ${status.model || model} en memoria…`,
        busy: true,
      };
    }
    return {
      title: 'Generando',
      detail: `Generando respuesta con ${status.model || model}…`,
      busy: false,
    };
  }

  if (slow) {
    return {
      title: 'Cargando',
      detail: 'El modelo se está cargando; puede tardar un minuto…',
      busy: true,
    };
  }

  return { title: 'Pensando', detail: 'Preparando la respuesta…', busy: false };
}

export function LiveAssistantMessage({
  content,
  thinking,
  model,
  streaming,
  status = null,
}: {
  content: string;
  thinking: string;
  model: string;
  streaming: boolean;
  status?: ModelStatus | null;
}) {
  // El primer token puede tardar si el modelo aún se está cargando en memoria.
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!streaming || content || thinking || status) {
      setSlow(false);
      return;
    }
    const timer = window.setTimeout(() => setSlow(true), 45_000);
    return () => window.clearTimeout(timer);
  }, [streaming, content, thinking, status]);

  const phase = modelPhase(status, slow, model);

  return (
    <div className="anim-in py-3">
      <div className="mb-1.5 flex items-center gap-2">
        <Avatar />
        <span className="text-[12.5px] font-medium text-ink-soft">{model}</span>
        {streaming && (
          <span
            className="inline-flex items-center gap-1 rounded-full border border-line bg-surface px-2 py-0.5 text-[10.5px] uppercase tracking-wide text-muted"
            aria-live="polite"
          >
            {phase.busy && <Loader2 size={10} className="animate-spin" />}
            {phase.title}
          </span>
        )}
      </div>

      <div className="pl-[34px]">
        {!content && streaming && (
          <div className="mb-2 space-y-1.5 text-[13px] text-muted">
            <div className="flex min-h-6 items-center gap-1.5">
              {phase.busy ? (
                <Loader2 size={13} className="shrink-0 animate-spin" aria-hidden="true" />
              ) : (
                <span className="thinking-dots inline-flex gap-0.5">
                  <span>·</span>
                  <span>·</span>
                  <span>·</span>
                </span>
              )}
              <span>{phase.detail}</span>
            </div>
            {phase.busy && (
              <span
                className="indeterminate-bar relative block h-1 w-full max-w-[280px] rounded-full"
                role="progressbar"
                aria-label={phase.title}
              />
            )}
          </div>
        )}

        <Thinking text={thinking} streaming={streaming && !content} />

        {content && (
          <div className="relative">
            <Markdown content={content} />
            {streaming && <span className="cursor-blink" aria-hidden="true" />}
          </div>
        )}
      </div>
    </div>
  );
}
