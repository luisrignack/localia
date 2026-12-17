import { useEffect, useState } from 'react';
import { Pencil, Trash2 } from 'lucide-react';
import type { Assistant, ModelInfo, User } from '../lib/types.ts';
import { api, ApiError } from '../lib/api.ts';
import { useToast } from '../lib/toast.tsx';
import Modal from './Modal.tsx';
import { Button, Field, Select } from './ui.tsx';
import { ASSISTANT_ICON_OPTIONS } from './AssistantIcon.tsx';
import { AssistantTile } from './AssistantTile.tsx';
import { cn } from '../lib/utils.ts';

interface Props {
  open: boolean;
  user: User;
  assistants: Assistant[];
  models: ModelInfo[];
  defaultModel: string;
  maxUserContext: number;
  onClose: () => void;
  onChanged: () => Promise<void> | void;
}

const CONTEXT_OPTIONS = [2048, 4096, 8192, 16384, 32768, 65536, 131072];

function AssistantForm({
  assistant,
  user,
  models,
  defaultModel,
  maxUserContext,
  onSaved,
  onCancel,
}: {
  assistant: Assistant | null;
  user: User;
  models: ModelInfo[];
  defaultModel: string;
  maxUserContext: number;
  onSaved: () => void;
  onCancel: () => void;
}) {
  const { push } = useToast();
  const isAdmin = user.role === 'admin';
  const [name, setName] = useState(assistant?.name ?? '');
  const [description, setDescription] = useState(assistant?.description ?? '');
  const [icon, setIcon] = useState(assistant?.icon ?? 'bot');
  const [systemPrompt, setSystemPrompt] = useState(assistant?.systemPrompt ?? '');
  const [model, setModel] = useState(
    assistant?.model ?? (isAdmin ? (models[0]?.name ?? defaultModel) : defaultModel),
  );
  const [temperature, setTemperature] = useState(assistant?.temperature ?? 0.7);
  const [numCtx, setNumCtx] = useState(assistant?.numCtx ?? 8192);
  const [documentMode, setDocumentMode] = useState<'' | 'docx' | 'pptx'>(
    assistant?.documentMode ?? '',
  );
  const [visibility, setVisibility] = useState<'private' | 'global'>(
    assistant?.visibility ?? 'private',
  );
  const [saving, setSaving] = useState(false);

  const modelContext = models.find((item) => item.name === model)?.context ?? 131072;
  const maxAllowed = Math.min(modelContext, isAdmin ? 131072 : maxUserContext);
  const options = CONTEXT_OPTIONS.filter((value) => value <= maxAllowed);
  if (!options.includes(numCtx) && numCtx <= maxAllowed) options.push(numCtx);
  options.sort((a, b) => a - b);

  const submit = async () => {
    const trimmed = name.trim();
    if (!trimmed) {
      push('El nombre es obligatorio', 'error');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        name: trimmed,
        description: description.trim(),
        icon,
        systemPrompt,
        model,
        temperature,
        numCtx,
        documentMode: documentMode || null,
        visibility,
      };
      if (assistant) await api.updateAssistant(assistant.id, payload);
      else await api.createAssistant(payload);
      push(assistant ? 'Asistente actualizado' : 'Asistente creado', 'success');
      onSaved();
    } catch (err) {
      push(err instanceof ApiError ? err.message : 'No se pudo guardar el asistente', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-[13.5px] font-semibold">
          {assistant ? 'Editar asistente' : 'Nuevo asistente'}
        </h3>
        <Button variant="ghost" size="sm" onClick={onCancel}>
          Volver a la lista
        </Button>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Nombre">
          <input
            value={name}
            onChange={(event) => setName(event.target.value.slice(0, 80))}
            placeholder="Ej.: Experto en Kubernetes"
            className="h-9 w-full rounded-sm border border-line bg-surface px-3 text-[13.5px] focus:border-cyan focus:ring-2 focus:ring-cyan/20 focus:outline-none"
          />
        </Field>
        <Field label="Icono y color" hint="El icono y el color identifican la tecnología">
          <div className="flex items-center gap-2">
            <AssistantTile
              assistant={{ id: assistant?.id ?? 'preview', name: name || 'Asistente', icon }}
              size="sm"
            />
            <Select
              value={icon}
              onChange={(event) => setIcon(event.target.value)}
              className="min-w-0 flex-1"
            >
              {ASSISTANT_ICON_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>
          </div>
        </Field>
      </div>

      <Field label="Descripción" hint={`${description.length} / 500`}>
        <input
          value={description}
          onChange={(event) => setDescription(event.target.value.slice(0, 500))}
          placeholder="Para qué sirve este asistente"
          className="h-9 w-full rounded-sm border border-line bg-surface px-3 text-[13.5px] focus:border-cyan focus:ring-2 focus:ring-cyan/20 focus:outline-none"
        />
      </Field>

      <Field label="Instrucciones del sistema" hint={`${systemPrompt.length} / 8000`}>
        <textarea
          value={systemPrompt}
          onChange={(event) => setSystemPrompt(event.target.value.slice(0, 8000))}
          rows={7}
          placeholder="Ej.: Eres un ingeniero SRE experto en Kubernetes…"
          className="w-full resize-y rounded-sm border border-line bg-surface px-3 py-2 text-[13.5px] leading-relaxed focus:border-cyan focus:ring-2 focus:ring-cyan/20 focus:outline-none"
        />
      </Field>

      <div className="grid gap-4 sm:grid-cols-2">
        {isAdmin ? (
          <Field label="Modelo">
            <Select
              value={model}
              onChange={(event) => setModel(event.target.value)}
              disabled={models.length === 0}
            >
              {models.map((item) => (
                <option key={item.name} value={item.name}>
                  {item.name}
                </option>
              ))}
            </Select>
          </Field>
        ) : (
          <Field label="Modelo" hint="Asignado por el administrador">
            <p className="flex h-9 items-center truncate rounded-sm border border-line bg-surface px-3 text-[13.5px] text-muted">
              {defaultModel}
            </p>
          </Field>
        )}

        <Field label="Ventana de contexto" hint="tokens">
          <Select value={numCtx} onChange={(event) => setNumCtx(Number(event.target.value))}>
            {options.map((value) => (
              <option key={value} value={value}>
                {value.toLocaleString('es-ES')}
              </option>
            ))}
          </Select>
        </Field>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Temperatura" hint={temperature.toFixed(1)}>
          <input
            type="range"
            min={0}
            max={2}
            step={0.1}
            value={temperature}
            onChange={(event) => setTemperature(Number(event.target.value))}
            className="w-full accent-[var(--c-accent)]"
          />
        </Field>

        <Field label="Modo documento">
          <Select
            value={documentMode}
            onChange={(event) => setDocumentMode(event.target.value as '' | 'docx' | 'pptx')}
          >
            <option value="">Sin modo documento</option>
            <option value="docx">Word (.docx)</option>
            <option value="pptx">PowerPoint (.pptx)</option>
          </Select>
        </Field>
      </div>

      {isAdmin && (
        <Field
          label="Visibilidad"
          hint="Los globales se muestran a los usuarios con asistentes activados"
        >
          <Select
            value={visibility}
            onChange={(event) => setVisibility(event.target.value as 'private' | 'global')}
          >
            <option value="private">Privado (solo yo)</option>
            <option value="global">Global (usuarios con asistentes activados)</option>
          </Select>
        </Field>
      )}

      <div className="flex justify-end gap-2 pt-1">
        <Button variant="ghost" onClick={onCancel}>
          Cancelar
        </Button>
        <Button variant="primary" onClick={submit} disabled={saving}>
          {saving ? 'Guardando…' : 'Guardar asistente'}
        </Button>
      </div>
    </div>
  );
}

export default function AssistantsDialog({
  open,
  user,
  assistants,
  models,
  defaultModel,
  maxUserContext,
  onClose,
  onChanged,
}: Props) {
  const { push } = useToast();
  const isAdmin = user.role === 'admin';
  const [editing, setEditing] = useState<'new' | Assistant | null>(null);

  useEffect(() => {
    if (!open) setEditing(null);
  }, [open]);

  const canManage = (assistant: Assistant): boolean =>
    assistant.visibility === 'global' ? isAdmin : assistant.ownerId === user.id;

  const remove = async (assistant: Assistant) => {
    if (
      !window.confirm(
        `¿Eliminar el asistente «${assistant.name}»? Las conversaciones ya creadas se conservan.`,
      )
    ) {
      return;
    }
    try {
      await api.deleteAssistant(assistant.id);
      push('Asistente eliminado', 'success');
      await onChanged();
    } catch (err) {
      push(err instanceof ApiError ? err.message : 'No se pudo eliminar el asistente', 'error');
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Asistentes"
      description="Configuraciones reutilizables de conversación. Los asistentes no comparten conversaciones ni archivos."
      size="lg"
      footer={
        <Button variant="secondary" onClick={onClose}>
          Cerrar
        </Button>
      }
    >
      {editing ? (
        <AssistantForm
          key={editing === 'new' ? 'new' : editing.id}
          assistant={editing === 'new' ? null : editing}
          user={user}
          models={models}
          defaultModel={defaultModel}
          maxUserContext={maxUserContext}
          onCancel={() => setEditing(null)}
          onSaved={async () => {
            setEditing(null);
            await onChanged();
          }}
        />
      ) : (
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <p className="text-[12.5px] text-muted">
              {isAdmin
                ? 'Como administrador puedes publicar asistentes globales para los usuarios con asistentes activados.'
                : 'Puedes crear asistentes privados; los globales los publica un administrador.'}
            </p>
            <Button variant="primary" size="sm" onClick={() => setEditing('new')}>
              Nuevo asistente
            </Button>
          </div>

          {assistants.length === 0 && (
            <p className="rounded-sm bg-surface-2 px-3 py-4 text-center text-[13px] text-muted">
              Todavía no hay asistentes.
            </p>
          )}

          <ul className="space-y-1.5">
            {assistants.map((assistant) => {
              const editable = canManage(assistant);
              return (
                <li
                  key={assistant.id}
                  className={cn(
                    'flex items-start gap-3 rounded-md border border-line bg-surface px-3 py-2.5',
                  )}
                >
                  <span className="mt-0.5 shrink-0">
                    <AssistantTile assistant={assistant} size="sm" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-2 text-[13px] font-medium text-ink">
                      {assistant.name}
                      <span className="rounded-full border border-line px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-[0.06em] text-faint">
                        {assistant.visibility === 'global' ? 'Global' : 'Privado'}
                      </span>
                    </p>
                    {assistant.description && (
                      <p className="mt-0.5 text-[12px] text-muted">{assistant.description}</p>
                    )}
                    <p className="mt-1 text-[11px] text-faint">
                      {assistant.model} · temp. {assistant.temperature.toFixed(1)} · contexto{' '}
                      {assistant.numCtx.toLocaleString('es-ES')}
                    </p>
                  </div>
                  {editable && (
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setEditing(assistant)}
                        className="rounded-sm p-1.5 text-muted transition hover:bg-surface-3 hover:text-ink"
                        aria-label={`Editar ${assistant.name}`}
                        title="Editar"
                      >
                        <Pencil size={14} />
                      </button>
                      <button
                        type="button"
                        onClick={() => void remove(assistant)}
                        className="rounded-sm p-1.5 text-muted transition hover:bg-danger/10 hover:text-danger"
                        aria-label={`Eliminar ${assistant.name}`}
                        title="Eliminar"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </Modal>
  );
}
