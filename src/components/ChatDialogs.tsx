import type { Assistant, AssistantLayout, Conversation, ModelInfo, User } from '../lib/types.ts';
import SettingsDialog from './SettingsDialog.tsx';
import UsersDialog from './UsersDialog.tsx';
import AccountDialog from './AccountDialog.tsx';
import AssistantsDialog from './AssistantsDialog.tsx';
import Modal from './Modal.tsx';
import { Button } from './ui.tsx';

interface SettingsPatch {
  title: string;
  systemPrompt: string;
  temperature: number;
  numCtx: number;
  model: string;
}

interface Props {
  settingsOpen: boolean;
  conversation: Conversation | null;
  models: ModelInfo[];
  isAdmin: boolean;
  defaultModel: string;
  effectiveModelValue: string;
  maxUserContext: number;
  onCloseSettings: () => void;
  onSaveSettings: (patch: SettingsPatch) => Promise<void>;
  usersOpen: boolean;
  user: User;
  onCloseUsers: () => void;
  onLayoutChange: (layout: AssistantLayout) => void;
  assistantsOpen: boolean;
  assistants: Assistant[];
  onCloseAssistants: () => void;
  onAssistantsChanged: () => Promise<void>;
  accountOpen: boolean;
  onCloseAccount: () => void;
  pendingDelete: Conversation | null;
  onCloseDelete: () => void;
  onConfirmDelete: () => Promise<void>;
}

/** Diálogos de ajustes, administración de usuarios y confirmación de borrado. */
export default function ChatDialogs({
  settingsOpen,
  conversation,
  models,
  isAdmin,
  defaultModel,
  effectiveModelValue,
  maxUserContext,
  onCloseSettings,
  onSaveSettings,
  usersOpen,
  user,
  onCloseUsers,
  onLayoutChange,
  assistantsOpen,
  assistants,
  onCloseAssistants,
  onAssistantsChanged,
  accountOpen,
  onCloseAccount,
  pendingDelete,
  onCloseDelete,
  onConfirmDelete,
}: Props) {
  return (
    <>
      <SettingsDialog
        open={settingsOpen}
        conversation={conversation}
        models={models}
        canChangeModel={isAdmin}
        fixedModel={defaultModel || effectiveModelValue}
        maxContext={isAdmin ? undefined : maxUserContext}
        onClose={onCloseSettings}
        onSave={onSaveSettings}
      />
      <UsersDialog
        open={usersOpen}
        currentUser={user}
        onClose={onCloseUsers}
        onLayoutChange={onLayoutChange}
      />
      <AssistantsDialog
        open={assistantsOpen}
        user={user}
        assistants={assistants}
        models={models}
        defaultModel={defaultModel || effectiveModelValue}
        maxUserContext={maxUserContext}
        onClose={onCloseAssistants}
        onChanged={onAssistantsChanged}
      />
      <AccountDialog open={accountOpen} onClose={onCloseAccount} />

      <Modal
        open={Boolean(pendingDelete)}
        onClose={onCloseDelete}
        title="Eliminar conversación"
        description="Esta acción no se puede deshacer."
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={onCloseDelete}>
              Cancelar
            </Button>
            <Button
              variant="primary"
              className="bg-danger text-white hover:bg-danger/90"
              onClick={onConfirmDelete}
            >
              Eliminar
            </Button>
          </>
        }
      >
        <p className="text-[13.5px] text-ink-soft">
          Se eliminará{' '}
          <strong className="font-semibold">{pendingDelete?.title || 'esta conversación'}</strong> y
          todos sus mensajes.
        </p>
      </Modal>
    </>
  );
}
