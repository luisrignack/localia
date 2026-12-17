import type { Assistant, AssistantLayout, Conversation, User } from '../lib/types.ts';
import type { PromptCard } from '../lib/prompts.ts';
import { greetingFor } from '../lib/greeting.ts';
import AssistantWelcome from './AssistantWelcome.tsx';

interface Props {
  visible: boolean;
  layout: AssistantLayout;
  assistantsEnabled: boolean;
  assistants: Assistant[];
  activeKey: string;
  disabled: boolean;
  activeAssistant: Assistant | null;
  conversation: Conversation | null;
  welcomeQuestion: string | null;
  user: User;
  prompts: PromptCard[];
  activeModelName: string;
  onSelectAssistant: (assistant: Assistant | null) => void;
  onManageAssistants: () => void;
  onChoosePrompt: (prompt: string) => void;
}

/** Pantalla de bienvenida / conversación vacía según el estilo de asistentes. */
export default function ChatWelcome({
  visible,
  layout,
  assistantsEnabled,
  assistants,
  activeKey,
  disabled,
  activeAssistant,
  conversation,
  welcomeQuestion,
  user,
  prompts,
  activeModelName,
  onSelectAssistant,
  onManageAssistants,
  onChoosePrompt,
}: Props) {
  if (!visible) return null;

  if (layout === 'welcome' && assistantsEnabled) {
    return (
      <div className="flex min-h-[calc(100dvh-310px)] flex-col items-center justify-center px-2 py-3">
        <AssistantWelcome
          assistants={assistants}
          activeKey={activeKey}
          disabled={disabled}
          onSelect={onSelectAssistant}
          onManage={onManageAssistants}
        />
      </div>
    );
  }

  return (
    <div className="flex min-h-[calc(100dvh-340px)] flex-col items-center justify-center px-2 py-6">
      <div className="w-full max-w-[720px]">
        <div className="text-center">
          <p className="text-[10.5px] font-semibold uppercase tracking-[0.16em] text-accent">
            {assistantsEnabled && activeAssistant && !conversation
              ? 'Asistente'
              : `${greetingFor(new Date())}${user.displayName ? `, ${user.displayName}` : ''}`}
          </p>
          <h1 className="mx-auto mt-3 max-w-[24ch] text-[26px] font-semibold leading-[1.15] tracking-[-0.025em] sm:text-[32px]">
            {assistantsEnabled && activeAssistant && !conversation
              ? activeAssistant.name
              : (welcomeQuestion ?? '¿En qué estás pensando?')}
          </h1>
          <p className="mt-3 text-[13px] text-muted">
            {assistantsEnabled && activeAssistant && !conversation ? (
              activeAssistant.description || 'Escribe tu pregunta para empezar.'
            ) : (
              <>
                Conectado a <span className="font-medium text-ink-soft">{activeModelName}</span> en
                la red local de ETECSA.
              </>
            )}
          </p>
        </div>

        {!(assistantsEnabled && activeAssistant && !conversation) && (
          <div className="mt-8 grid w-full grid-cols-1 gap-2.5 sm:grid-cols-3">
            {prompts.map((card) => (
              <button
                key={card.id}
                type="button"
                onClick={() => onChoosePrompt(card.prompt)}
                title={card.prompt}
                className="group rounded-md border border-line bg-surface px-4 py-3.5 text-left transition hover:border-cyan hover:bg-surface-2"
              >
                <span className="mb-1 block text-[10px] font-semibold uppercase tracking-[0.09em] text-accent">
                  {card.category}
                </span>
                <span className="block text-[13px] font-medium leading-snug text-ink-soft transition group-hover:text-ink">
                  {card.title}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
