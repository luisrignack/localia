import { useEffect, useRef, type KeyboardEvent } from 'react';
import {
  ArrowUp,
  FileSpreadsheet,
  FileText,
  Loader2,
  Paperclip,
  Presentation,
  Square,
  X,
} from 'lucide-react';
import { cn } from '../lib/utils.ts';
import { formatBytes } from '../lib/format.ts';
import type { AttachmentMeta } from '../lib/types.ts';

export type DocumentMode = 'docx' | 'pptx' | null;

const ACCEPT = '.txt,.md,.csv,.tsv,.json,.log,.docx,.xlsx,.pdf,.png,.jpg,.jpeg,.jfif,.webp,.gif';

const IMAGE_KINDS = new Set<AttachmentMeta['kind']>(['png', 'jpg', 'webp', 'gif']);

export function isImageAttachment(attachment: AttachmentMeta): boolean {
  return IMAGE_KINDS.has(attachment.kind);
}

function attachmentIcon(kind: AttachmentMeta['kind']) {
  if (kind === 'docx') return <FileText size={13} />;
  if (kind === 'xlsx') return <FileSpreadsheet size={13} />;
  if (IMAGE_KINDS.has(kind)) return <FileText size={13} />;
  return <FileText size={13} />;
}

function AttachmentChip({
  attachment,
  onRemove,
}: {
  attachment: AttachmentMeta;
  onRemove: () => void;
}) {
  const isImage = IMAGE_KINDS.has(attachment.kind) && Boolean(attachment.url);
  return (
    <span
      className="inline-flex max-w-[240px] items-center gap-1.5 rounded-lg border border-line bg-surface-2 py-1 pl-2 pr-1 text-[11.5px] text-ink-soft"
      title={
        attachment.truncated
          ? `${attachment.filename} · se leerá solo el comienzo del archivo`
          : `${attachment.filename} · ${formatBytes(attachment.bytes)}`
      }
    >
      {isImage ? (
        <img src={attachment.url!} alt="" className="h-6 w-6 shrink-0 rounded object-cover" />
      ) : (
        <span className="text-faint" aria-hidden="true">
          {attachmentIcon(attachment.kind)}
        </span>
      )}
      <span className="truncate">{attachment.filename}</span>
      <span className="shrink-0 text-faint">{formatBytes(attachment.bytes)}</span>
      <button
        type="button"
        onClick={onRemove}
        className="grid h-4 w-4 shrink-0 place-items-center rounded text-faint transition hover:bg-surface-3 hover:text-ink"
        aria-label={`Quitar ${attachment.filename}`}
        title="Quitar archivo"
      >
        <X size={11} />
      </button>
    </span>
  );
}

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
  attachments?: AttachmentMeta[];
  uploading?: boolean;
  onAddFiles?: (files: File[]) => void;
  onRemoveAttachment?: (id: string) => void;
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
        disabled && 'cursor-not-allowed opacity-40',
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
  attachments = [],
  uploading = false,
  onAddFiles,
  onRemoveAttachment,
}: Props) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
  }, [value]);

  useEffect(() => {
    if (!streaming) textareaRef.current?.focus();
  }, [streaming]);

  const busy = streaming || Boolean(disabled) || uploading;

  const canSend = Boolean(value.trim()) || attachments.length > 0;
  const submit = () => {
    if (!canSend || busy) return;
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

  const modeLabel =
    documentMode === 'docx' ? 'Word' : documentMode === 'pptx' ? 'PowerPoint' : null;

  return (
    <div className="mx-auto w-full max-w-3xl px-3 pb-3 sm:px-6 sm:pb-5">
      <div
        className={cn(
          'rounded-[18px] border border-line bg-surface p-2 shadow-[var(--shadow-soft)]',
          'transition focus-within:border-cyan focus-within:ring-2 focus-within:ring-cyan/20',
          disabled && 'opacity-60',
        )}
      >
        <div className="flex items-center gap-1 px-1 pb-1.5">
          {onAddFiles && (
            <>
              <input
                ref={fileRef}
                type="file"
                multiple
                accept={ACCEPT}
                className="hidden"
                onChange={(event) => {
                  const files = Array.from(event.target.files ?? []);
                  event.target.value = '';
                  if (files.length) onAddFiles(files);
                }}
              />
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                disabled={streaming || Boolean(disabled) || uploading}
                className="inline-flex items-center gap-1.5 rounded-lg border border-transparent px-2 py-1 text-[11.5px] font-medium text-muted transition hover:border-cyan/50 hover:bg-accent-soft hover:text-accent disabled:cursor-not-allowed disabled:opacity-40"
                title="Adjuntar un documento o una imagen (.docx, .xlsx, .pdf, .txt, .png, .jpg)"
                aria-label="Adjuntar documento o imagen"
              >
                {uploading ? (
                  <Loader2 size={13} className="animate-spin" />
                ) : (
                  <Paperclip size={13} />
                )}
                <span className="hidden sm:inline">Adjuntar</span>
              </button>
            </>
          )}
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

        {attachments.length > 0 && (
          <div className="flex flex-wrap gap-1.5 px-2 pb-1.5">
            {attachments.map((attachment) => (
              <AttachmentChip
                key={attachment.id}
                attachment={attachment}
                onRemove={() => onRemoveAttachment?.(attachment.id)}
              />
            ))}
          </div>
        )}

        <div className="flex items-end gap-2 pl-2.5">
          <img
            src="/brand/artificial-intelligence.gif"
            alt=""
            aria-hidden="true"
            className="mb-1.5 h-8 w-8 shrink-0 select-none rounded-full object-cover"
          />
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
              disabled={!canSend || busy}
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
