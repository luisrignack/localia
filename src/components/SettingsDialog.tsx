import { useEffect, useState } from 'react';
import type { Conversation, ModelInfo } from '../lib/types.ts';
import Modal from './Modal.tsx';
import { Button, Field, Select } from './ui.tsx';

interface Props {
  open: boolean;
  conversation: Conversation | null;
  models: ModelInfo[];
  canChangeModel?: boolean;
  fixedModel?: string;
  /** Límite de contexto para este rol; `undefined` = límite del modelo. */
  maxContext?: number;
  onClose: () => void;
  onSave: (patch: {
    title: string;
    systemPrompt: string;
    temperature: number;
    numCtx: number;
    model: string;
  }) => Promise<void> | void;
}

const CONTEXT_OPTIONS = [2048, 4096, 8192, 16384, 32768, 65536, 131072];

export default function SettingsDialog({
  open,
  conversation,
  models,
  canChangeModel = true,
  fixedModel,
  maxContext,
  onClose,
  onSave,
}: Props) {
  const [title, setTitle] = useState('');
  const [systemPrompt, setSystemPrompt] = useState('');
  const [temperature, setTemperature] = useState(0.8);
  const [numCtx, setNumCtx] = useState(8192);
  const [model, setModel] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open || !conversation) return;
    setTitle(conversation.title);
    setSystemPrompt(conversation.systemPrompt);
    setTemperature(conversation.temperature);
    setNumCtx(Math.min(conversation.numCtx, maxContext ?? conversation.numCtx));
    setModel(canChangeModel ? conversation.model : fixedModel || conversation.model);
  }, [open, conversation, canChangeModel, fixedModel, maxContext]);

  if (!conversation) return null;

  const selected = models.find((item) => item.name === model);
  const modelContext = selected?.context ?? 131072;
  const maxAllowed = Math.min(modelContext, maxContext ?? 131072);
  const options = CONTEXT_OPTIONS.filter((value) => value <= maxAllowed);
  if (!options.includes(numCtx) && numCtx <= maxAllowed) options.push(numCtx);
  options.sort((a, b) => a - b);

  const submit = async () => {
    setSaving(true);
    try {
      await onSave({ title: title.trim(), systemPrompt, temperature, numCtx, model });
      onClose();
    } catch {
      // El aviso de error lo muestra la página; el diálogo permanece abierto.
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Ajustes de la conversación"
      description="Estos valores se aplican a los próximos mensajes."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button variant="primary" onClick={submit} disabled={saving || !model}>
            {saving ? 'Guardando…' : 'Guardar'}
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        <Field label="Título">
          <input
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="Título de la conversación"
            className="h-9 w-full rounded-sm border border-line bg-surface px-3 text-[13.5px] focus:border-cyan focus:ring-2 focus:ring-cyan/20 focus:outline-none"
            maxLength={200}
          />
        </Field>

        <Field label="Instrucciones del sistema" hint={`${systemPrompt.length} / 8000`}>
          <textarea
            value={systemPrompt}
            onChange={(event) => setSystemPrompt(event.target.value.slice(0, 8000))}
            rows={5}
            placeholder="Ej.: Responde en español, con ejemplos de código cuando sea útil."
            className="w-full resize-y rounded-sm border border-line bg-surface px-3 py-2 text-[13.5px] leading-relaxed focus:border-cyan focus:ring-2 focus:ring-cyan/20 focus:outline-none"
          />
        </Field>

        <div className="grid gap-4 sm:grid-cols-2">
          {canChangeModel ? (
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
              <p
                className="flex h-9 items-center truncate rounded-sm border border-line bg-surface px-3 text-[13.5px] text-muted"
                title={fixedModel || model}
              >
                {fixedModel || model}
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
          <div className="mt-1 flex justify-between text-[11px] text-faint">
            <span>Precisa</span>
            <span>Creativa</span>
          </div>
        </Field>

        {selected && (
          <p className="rounded-sm bg-surface-2 px-3 py-2 text-[12px] text-muted">
            {selected.name} · {selected.params || '—'} · {selected.quant || '—'} · contexto{' '}
            {selected.context ? `${Math.round(selected.context / 1024)}k` : '—'}
          </p>
        )}
      </div>
    </Modal>
  );
}
