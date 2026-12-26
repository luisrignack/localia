import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { X } from 'lucide-react';
import type {
  Assistant,
  AssistantLayout,
  Conversation,
  Message,
  ModelInfo,
  User,
} from '../lib/types.ts';
import { isAssistantLayout } from '../lib/assistantLayout.ts';
import { cn } from '../lib/utils.ts';
import type { PromptCard } from '../lib/prompts.ts';
import { api, ApiError } from '../lib/api.ts';
import { downloadUrl, conversationLabel } from '../lib/format.ts';
import { pickWelcomeQuestion, readRecentQuestions, rememberQuestion } from '../lib/greeting.ts';
import { buildShareMailto } from '../lib/share.ts';
import { useToast } from '../lib/toast.tsx';
import Sidebar from '../components/Sidebar.tsx';
import TopBar from '../components/TopBar.tsx';
import Composer, { type DocumentMode } from '../components/Composer.tsx';
import {
  AssistantMessageItem,
  LiveAssistantMessage,
  UserMessageItem,
} from '../components/Message.tsx';
import { AssistantTile } from '../components/AssistantTile.tsx';
import AssistantRail from '../components/AssistantRail.tsx';
import AssistantDock from '../components/AssistantDock.tsx';
import AssistantStrip from '../components/AssistantStrip.tsx';
import AssistantPalette from '../components/AssistantPalette.tsx';
import AssistantPanel from '../components/AssistantPanel.tsx';
import ChatWelcome from '../components/ChatWelcome.tsx';
import ChatDialogs from '../components/ChatDialogs.tsx';
import { useChatStream } from '../hooks/useChatStream.ts';
import { useAttachmentDraft } from '../hooks/useAttachmentDraft.ts';

export default function ChatPage({
  user,
  prompts,
  onLogout,
}: {
  user: User;
  prompts: PromptCard[];
  onLogout: () => void;
}) {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { push } = useToast();

  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [conversation, setConversation] = useState<Conversation | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [models, setModels] = useState<ModelInfo[]>([]);
  const [defaultModel, setDefaultModel] = useState('');
  const [maxUserContext, setMaxUserContext] = useState(32_768);
  const isAdmin = user.role === 'admin';
  const [online, setOnline] = useState(false);
  const [model, setModel] = useState(() => localStorage.getItem('localia.model') ?? '');
  const [switchingModel, setSwitchingModel] = useState(false);
  const [search, setSearch] = useState('');
  const [input, setInput] = useState('');
  const [documentMode, setDocumentMode] = useState<DocumentMode>(null);
  const [loading, setLoading] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [historyCollapsed, setHistoryCollapsed] = useState(false);
  const [historyTouched, setHistoryTouched] = useState(false);

  const [welcomeQuestion, setWelcomeQuestion] = useState<string | null>(null);
  const [historyReady, setHistoryReady] = useState(false);

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [usersOpen, setUsersOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [assistantsOpen, setAssistantsOpen] = useState(false);
  const [assistants, setAssistants] = useState<Assistant[]>([]);
  const [assistantsEnabled, setAssistantsEnabled] = useState(isAdmin);
  const [assistantLayout, setAssistantLayout] = useState<AssistantLayout>('sidebar');
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [panelOpen, setPanelOpen] = useState(() =>
    typeof window === 'undefined' ? true : window.matchMedia('(min-width: 1024px)').matches,
  );
  const [selectedAssistant, setSelectedAssistant] = useState<Assistant | null>(null);
  const [pendingDelete, setPendingDelete] = useState<Conversation | null>(null);

  const scrollRef = useRef<HTMLElement>(null);
  const pinnedRef = useRef(true);
  const loadAbortRef = useRef<AbortController | null>(null);
  const { attachments, setAttachments, uploading, addFiles, removeAttachment } =
    useAttachmentDraft(push);

  /* --------------------------- modelos --------------------------- */

  const loadModels = useCallback(async () => {
    try {
      const data = await api.models();
      setOnline(data.online);
      setModels(data.models);
      if (data.defaultModel) setDefaultModel(data.defaultModel);
      if (data.maxUserContext) setMaxUserContext(data.maxUserContext);
      if (isAssistantLayout(data.assistantLayout)) setAssistantLayout(data.assistantLayout);
      setModel((current) => {
        if (!isAdmin) return data.defaultModel || current;
        if (current && data.models.some((item) => item.name === current)) return current;
        const loaded = data.models.find((item) => item.loaded);
        return loaded?.name ?? data.models[0]?.name ?? '';
      });
    } catch {
      setOnline(false);
    }
  }, [isAdmin]);

  useEffect(() => {
    void loadModels();
    const timer = window.setInterval(() => {
      if (!streamingRef.current) void loadModels();
    }, 30_000);
    return () => window.clearInterval(timer);
    // streamingRef es un ref estable del hook de streaming.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadModels]);

  useEffect(() => {
    if (isAdmin && model) localStorage.setItem('localia.model', model);
  }, [isAdmin, model]);

  /* ----------------------- asistentes ----------------------- */

  const refreshAssistants = useCallback(async () => {
    try {
      const data = await api.assistants();
      setAssistants(data.assistants);
      setAssistantsEnabled(isAdmin || data.enabled);
      if (isAssistantLayout(data.layout)) setAssistantLayout(data.layout);
    } catch {
      /* silencioso: se reintenta al recargar la página */
    }
  }, [isAdmin]);

  useEffect(() => {
    void refreshAssistants();
  }, [refreshAssistants]);

  const showAssistants = isAdmin || assistantsEnabled;

  // Ctrl/⌘ + K abre la paleta del estilo 05; se cierra al cambiar de estilo.
  useEffect(() => {
    if (assistantLayout !== 'command') {
      setPaletteOpen(false);
      return;
    }
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setPaletteOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [assistantLayout]);

  const activeAssistant = useMemo(() => {
    const targetId = conversation?.assistantId ?? selectedAssistant?.id ?? null;
    return targetId ? (assistants.find((item) => item.id === targetId) ?? null) : null;
  }, [assistants, conversation?.assistantId, selectedAssistant?.id]);

  const activeAssistantKey = activeAssistant?.id ?? 'general';

  /* ------------------------ conversaciones ----------------------- */

  const refreshConversations = useCallback(async (q = '') => {
    try {
      const data = await api.conversations(q);
      setConversations(data.conversations);
    } catch {
      /* silencioso: se reintenta al navegar */
    } finally {
      // Saber si hay historial antes de elegir el saludo de bienvenida.
      setHistoryReady(true);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(
      () => {
        void refreshConversations(search);
      },
      search ? 220 : 0,
    );
    return () => window.clearTimeout(timer);
  }, [search, refreshConversations]);

  const loadConversation = useCallback(
    async (conversationId: string) => {
      loadAbortRef.current?.abort();
      const controller = new AbortController();
      loadAbortRef.current = controller;

      setLoading(true);
      try {
        const data = await api.conversation(conversationId, controller.signal);
        setConversation(data.conversation);
        setMessages(data.messages);
        setModel(data.conversation.model);
        setSelectedAssistant(null);
      } catch (err) {
        if (controller.signal.aborted) return;
        if (err instanceof ApiError && err.status === 404) {
          push('Esa conversación ya no existe', 'error');
          navigate('/', { replace: true });
        } else if (!(err instanceof ApiError)) {
          push('No se pudo cargar la conversación', 'error');
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    },
    [navigate, push],
  );

  const { live, setLive, modelStatus, streaming, streamingRef, abortRef, runStream, stop } =
    useChatStream({
      push,
      search,
      refreshConversations,
      loadConversation,
      setConversation,
      setMessages,
    });

  useEffect(() => {
    // Los archivos pendientes pertenecen al borrador de la conversación abierta.
    setAttachments([]);
    if (!id) {
      setConversation(null);
      setMessages([]);
      setLive(null);
      return;
    }
    void loadConversation(id);
    // setAttachments/setLive son setters estables de useState.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, loadConversation]);

  /* ---------------------------- scroll --------------------------- */

  useEffect(() => {
    if (!pinnedRef.current) return;
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, live]);

  const onScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    pinnedRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 90;
  };

  /* ---------------------------- envío ---------------------------- */

  const send = async () => {
    const pending = attachments;
    const typed = input.trim();
    const hasOnlyImages =
      pending.length > 0 &&
      pending.every(
        (a) => a.kind === 'png' || a.kind === 'jpg' || a.kind === 'webp' || a.kind === 'gif',
      );
    const text =
      typed ||
      (hasOnlyImages
        ? 'Mira esta imagen y dime qué ves.'
        : pending.length
          ? 'Analiza el archivo adjunto.'
          : '');
    if (!text || streaming || uploading > 0) return;

    if (
      pending.some(
        (a) => a.kind === 'png' || a.kind === 'jpg' || a.kind === 'webp' || a.kind === 'gif',
      )
    ) {
      const active = models.find((m) => m.name === effectiveModelValue);
      if (
        active &&
        (active.capabilities ?? []).length > 0 &&
        !active.capabilities.includes('vision')
      ) {
        push(
          'El modelo seleccionado no puede ver imágenes. Cambia a un modelo con visión, como gemma4:e2b-it-qat.',
          'error',
        );
        return;
      }
    }
    if (!models.length) {
      push('No hay modelos disponibles. Comprueba que Ollama esté activo.', 'error');
      return;
    }

    const requestedDocument = documentMode ?? undefined;
    setInput('');
    setDocumentMode(null);
    setAttachments([]);

    let target = conversation;
    if (!target) {
      try {
        const created = selectedAssistant
          ? await api.startAssistantConversation(selectedAssistant.id)
          : await api.createConversation({ model: effectiveModelValue || models[0].name });
        target = created.conversation;
        setConversation(target);
        setSelectedAssistant(null);
        setConversations((current) => [target!, ...current]);
        navigate(`/c/${target.id}`, { replace: true });
      } catch (err) {
        push(err instanceof ApiError ? err.message : 'No se pudo crear la conversación', 'error');
        setInput(typed);
        setAttachments(pending);
        setDocumentMode(requestedDocument ?? null);
        return;
      }
    }

    const temp: Message = {
      id: `temp-${Date.now()}`,
      role: 'user',
      content: text,
      thinking: '',
      model: null,
      stats: null,
      stopped: false,
      createdAt: new Date().toISOString(),
      seq: Number.MAX_SAFE_INTEGER,
      attachments: pending,
    };
    setMessages((current) => [...current, temp]);
    pinnedRef.current = true;

    await runStream(target.id, {
      content: text,
      document: requestedDocument,
      attachmentIds: pending.map((attachment) => attachment.id),
    });
  };

  const regenerate = async () => {
    if (!conversation || streaming) return;

    const lastAssistant = [...messages].reverse().find((message) => message.role === 'assistant');
    if (lastAssistant) {
      setMessages((current) => current.filter((message) => message.id !== lastAssistant.id));
    }
    pinnedRef.current = true;
    await runStream(conversation.id, {
      regenerate: true,
      document: lastAssistant?.document?.kind,
    });
  };

  const editMessage = async (message: Message, content: string) => {
    if (!conversation || streaming) return;
    try {
      const result = await api.editMessage(conversation.id, message.id, content);
      const removed = new Set(result.deletedMessageIds);
      setMessages((current) =>
        current
          .filter((item) => !removed.has(item.id))
          .map((item) => (item.id === result.message.id ? { ...item, ...result.message } : item)),
      );
      pinnedRef.current = true;
      await runStream(conversation.id, { regenerate: true });
    } catch (err) {
      push(err instanceof ApiError ? err.message : 'No se pudo editar el mensaje', 'error');
    }
  };

  const convertMessage = async (message: Message, kind: 'docx' | 'pptx') => {
    if (!conversation) return;
    try {
      const data = await api.convertMessageDocument(conversation.id, message.id, kind);
      setMessages((current) =>
        current.map((item) =>
          item.id === message.id ? { ...item, document: data.document } : item,
        ),
      );
      if (data.created) {
        push(`Documento de ${kind === 'docx' ? 'Word' : 'PowerPoint'} generado`, 'success');
      } else {
        downloadUrl(data.document.url);
      }
    } catch (err) {
      push(err instanceof ApiError ? err.message : 'No se pudo generar el documento', 'error');
    }
  };

  /* -------------------------- historial -------------------------- */

  // Se oculta una sola vez, a los 40 s, si el usuario aún no ha usado el historial.
  const noteHistoryActivity = useCallback(() => {
    setHistoryTouched(true);
    setHistoryCollapsed(false);
  }, []);

  const collapseHistory = useCallback(() => {
    const active = document.activeElement;
    if (active instanceof HTMLElement && active.closest('aside')) active.blur();
    setSidebarOpen(false);
    setHistoryCollapsed(true);
  }, []);

  useEffect(() => {
    if (historyCollapsed || historyTouched) return;
    const timer = window.setTimeout(() => {
      if (window.matchMedia('(min-width: 768px)').matches) collapseHistory();
    }, 40_000);
    return () => window.clearTimeout(timer);
  }, [historyCollapsed, historyTouched, collapseHistory]);

  const openHistory = () => {
    if (window.matchMedia('(max-width: 767px)').matches) setSidebarOpen(true);
    noteHistoryActivity();
  };

  /* -------------------------- acciones --------------------------- */

  const choosePrompt = (prompt: string) => {
    setInput(prompt);
    window.requestAnimationFrame(() => {
      const textarea = document.querySelector<HTMLTextAreaElement>(
        'textarea[aria-label="Mensaje"]',
      );
      textarea?.focus();
      textarea?.setSelectionRange(prompt.length, prompt.length);
    });
  };

  const newChat = () => {
    if (streaming) return;
    setSidebarOpen(false);
    setPaletteOpen(false);
    navigate('/');
    setConversation(null);
    setMessages([]);
    setInput('');
    setAttachments([]);
    setDocumentMode(null);
    setSelectedAssistant(null);
    // Nuevo acceso a la bienvenida: rota la pregunta.
    setWelcomeQuestion(null);
  };

  const selectAssistant = (assistant: Assistant | null) => {
    if (streaming || !showAssistants) return;
    setPaletteOpen(false);
    if (!assistant) {
      newChat();
      return;
    }
    setSidebarOpen(false);
    navigate('/');
    setConversation(null);
    setMessages([]);
    setInput('');
    setAttachments([]);
    setDocumentMode(assistant.documentMode ?? null);
    setSelectedAssistant(assistant);
    setWelcomeQuestion(null);
  };

  const selectConversation = (conversationId: string) => {
    setSidebarOpen(false);
    if (conversationId === id) return;
    navigate(`/c/${conversationId}`);
  };

  const rename = async (target: Conversation, title: string) => {
    try {
      const data = await api.updateConversation(target.id, { title });
      setConversations((current) =>
        current.map((item) =>
          item.id === target.id ? { ...item, title: data.conversation.title } : item,
        ),
      );
      if (conversation?.id === target.id) setConversation(data.conversation);
    } catch (err) {
      push(err instanceof ApiError ? err.message : 'No se pudo renombrar', 'error');
    }
  };

  const togglePin = async (target: Conversation) => {
    try {
      const data = await api.updateConversation(target.id, { pinned: !target.pinned });
      setConversations((current) =>
        current.map((item) =>
          item.id === target.id ? { ...item, pinned: data.conversation.pinned } : item,
        ),
      );
      await refreshConversations(search);
    } catch (err) {
      push(err instanceof ApiError ? err.message : 'No se pudo fijar la conversación', 'error');
    }
  };

  const share = async (target: Conversation) => {
    try {
      const data = await api.shareConversation(target.id);
      setConversations((current) =>
        current.map((item) => (item.id === target.id ? data.conversation : item)),
      );
      if (conversation?.id === target.id) setConversation(data.conversation);

      const title = conversationLabel(target).replace(/\s+/g, ' ').slice(0, 140);
      const url = `${window.location.origin}/s/${data.token}`;
      if (navigator.clipboard) void navigator.clipboard.writeText(url).catch(() => {});

      window.location.assign(buildShareMailto({ title, url }));
      push('Enlace público creado. Abriendo tu cliente de correo…', 'success');
    } catch (err) {
      push(err instanceof ApiError ? err.message : 'No se pudo compartir', 'error');
    }
  };

  const unshare = async (target: Conversation) => {
    try {
      const data = await api.unshareConversation(target.id);
      setConversations((current) =>
        current.map((item) => (item.id === target.id ? data.conversation : item)),
      );
      if (conversation?.id === target.id) setConversation(data.conversation);
      push('Enlace público desactivado', 'success');
    } catch (err) {
      push(err instanceof ApiError ? err.message : 'No se pudo desactivar el enlace', 'error');
    }
  };

  const confirmDelete = async () => {
    if (!pendingDelete) return;
    const target = pendingDelete;
    setPendingDelete(null);
    try {
      await api.deleteConversation(target.id);
      setConversations((current) => current.filter((item) => item.id !== target.id));
      if (conversation?.id === target.id) {
        setConversation(null);
        setMessages([]);
        navigate('/');
      }
      push('Conversación eliminada', 'success');
    } catch (err) {
      push(err instanceof ApiError ? err.message : 'No se pudo eliminar', 'error');
    }
  };

  const changeModel = async (next: string) => {
    if (!isAdmin || next === model) return;
    const previous = model;
    setModel(next);
    setSwitchingModel(true);
    try {
      if (conversation) {
        const data = await api.updateConversation(conversation.id, { model: next });
        setConversation(data.conversation);
      } else {
        // En una conversación nueva no hay PATCH que libere el modelo anterior:
        // el servidor lo descarga antes de permitir cargar el elegido.
        await api.switchModel(next);
      }
    } catch (err) {
      setModel(previous);
      push(err instanceof ApiError ? err.message : 'No se pudo cambiar el modelo', 'error');
    } finally {
      setSwitchingModel(false);
    }
  };

  const saveSettings = async (patch: {
    title: string;
    systemPrompt: string;
    temperature: number;
    numCtx: number;
    model: string;
  }) => {
    if (!conversation) return;
    try {
      const data = await api.updateConversation(conversation.id, patch);
      setConversation(data.conversation);
      setModel(data.conversation.model);
      await refreshConversations(search);
      push('Ajustes guardados', 'success');
    } catch (err) {
      push(err instanceof ApiError ? err.message : 'No se pudieron guardar los ajustes', 'error');
      throw err;
    }
  };

  const logout = async () => {
    abortRef.current?.abort();
    try {
      await api.logout();
    } finally {
      onLogout();
    }
  };

  const exportConversation = (format: 'md' | 'json') => {
    if (!conversation) return;
    downloadUrl(api.exportUrl(conversation.id, format));
  };

  const effectiveModelValue = isAdmin ? model : defaultModel || model;

  const activeModelName = useMemo(() => {
    const found = models.find((item) => item.name === effectiveModelValue);
    return found?.name ?? effectiveModelValue ?? conversation?.model ?? 'modelo';
  }, [models, effectiveModelValue, conversation]);

  const sourcesFor = (message: Message): string[] => {
    const names = new Set<string>();
    for (const item of messages) {
      if (item.id === message.id) break;
      if (item.role === 'user') {
        for (const attachment of item.attachments ?? []) names.add(attachment.filename);
      }
    }
    return [...names].filter((name) => message.content.includes(name));
  };

  const showEmpty = !loading && messages.length === 0 && !live;

  useEffect(() => {
    if (!showEmpty || welcomeQuestion || !historyReady) return;
    const question = pickWelcomeQuestion({
      hasHistory: conversations.length > 0,
      recent: readRecentQuestions(user.id),
    });
    rememberQuestion(user.id, question);
    setWelcomeQuestion(question);
  }, [showEmpty, welcomeQuestion, historyReady, conversations.length, user.id]);

  return (
    <div className="flex h-dvh overflow-hidden bg-canvas">
      {showAssistants && assistantLayout === 'rail' && (
        <AssistantRail
          assistants={assistants}
          activeKey={activeAssistantKey}
          disabled={streaming}
          onSelect={selectAssistant}
          onManage={() => setAssistantsOpen(true)}
        />
      )}

      <Sidebar
        open={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        collapsed={historyCollapsed}
        onCollapse={collapseHistory}
        onInteract={noteHistoryActivity}
        conversations={conversations}
        activeId={id}
        search={search}
        onSearch={setSearch}
        layout={assistantLayout}
        assistantsEnabled={showAssistants}
        assistants={assistants}
        activeAssistantKey={activeAssistantKey}
        onSelectAssistant={selectAssistant}
        onManageAssistants={() => setAssistantsOpen(true)}
        onSelect={selectConversation}
        onNew={newChat}
        onRename={rename}
        onTogglePin={togglePin}
        onShare={share}
        onUnshare={unshare}
        onDelete={(target) => setPendingDelete(target)}
        user={user}
        onOpenUsers={() => setUsersOpen(true)}
        onOpenAccount={() => setAccountOpen(true)}
        onLogout={logout}
      />

      <div
        className={cn(
          'flex min-w-0 flex-1 flex-col',
          showAssistants && assistantLayout === 'rail' && 'pb-[64px] md:pb-0',
        )}
      >
        <TopBar
          conversation={conversation}
          models={models}
          model={effectiveModelValue}
          canChangeModel={isAdmin}
          defaultModel={defaultModel}
          online={online}
          streaming={streaming}
          switchingModel={switchingModel}
          sidebarCollapsed={historyCollapsed}
          onOpenSidebar={openHistory}
          onModelChange={changeModel}
          onRenameTitle={(title) => conversation && rename(conversation, title)}
          onOpenSettings={() => setSettingsOpen(true)}
          onExport={exportConversation}
          assistantSwitcher={
            showAssistants && assistantLayout === 'command'
              ? { assistant: activeAssistant, onOpen: () => setPaletteOpen(true) }
              : null
          }
          panelToggle={
            showAssistants && assistantLayout === 'panel'
              ? { open: panelOpen, onToggle: () => setPanelOpen((value) => !value) }
              : null
          }
        />

        <main ref={scrollRef} onScroll={onScroll} className="flex-1 overflow-y-auto">
          <div className="mx-auto w-full max-w-3xl px-4 py-4 sm:px-6">
            <ChatWelcome
              visible={showEmpty}
              layout={assistantLayout}
              assistantsEnabled={showAssistants}
              assistants={assistants}
              activeKey={activeAssistantKey}
              disabled={streaming}
              activeAssistant={showAssistants ? activeAssistant : null}
              conversation={conversation}
              welcomeQuestion={welcomeQuestion}
              user={user}
              prompts={prompts}
              activeModelName={activeModelName}
              onSelectAssistant={selectAssistant}
              onManageAssistants={() => setAssistantsOpen(true)}
              onChoosePrompt={choosePrompt}
            />

            {loading && (
              <div className="flex justify-center py-10 text-[13px] text-muted">
                Cargando conversación…
              </div>
            )}

            {!loading &&
              messages.map((message, index) =>
                message.role === 'user' ? (
                  <UserMessageItem
                    key={message.id}
                    message={message}
                    busy={streaming}
                    onEdit={editMessage}
                  />
                ) : (
                  <AssistantMessageItem
                    key={message.id}
                    message={message}
                    isLast={index === messages.length - 1}
                    busy={streaming}
                    sources={sourcesFor(message)}
                    onRegenerate={regenerate}
                    onConvert={convertMessage}
                  />
                ),
              )}

            {live && (
              <LiveAssistantMessage
                content={live.content}
                thinking={live.thinking}
                model={activeModelName}
                streaming={streaming}
                status={modelStatus}
              />
            )}
          </div>
        </main>

        {showAssistants && assistantLayout === 'dock' && (
          <AssistantDock
            assistants={assistants}
            activeKey={activeAssistantKey}
            disabled={streaming}
            onSelect={selectAssistant}
            onManage={() => setAssistantsOpen(true)}
          />
        )}

        {showAssistants && assistantLayout === 'strip' && (
          <div className="mx-auto w-full max-w-3xl px-3 pt-2 sm:px-6">
            <AssistantStrip
              assistants={assistants}
              activeKey={activeAssistantKey}
              disabled={streaming}
              onSelect={selectAssistant}
              onManage={() => setAssistantsOpen(true)}
            />
          </div>
        )}

        {showAssistants && activeAssistant && (
          <div className="mx-auto w-full max-w-3xl px-4 pt-2 sm:px-6">
            <span className="inline-flex max-w-full items-center gap-2 rounded-full border border-line bg-surface py-0.5 pl-0.5 pr-2.5 text-[11.5px] text-muted">
              <AssistantTile assistant={activeAssistant} size="xs" />
              <span className="truncate">{activeAssistant.name}</span>
              {selectedAssistant && !conversation && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedAssistant(null);
                    setDocumentMode(null);
                  }}
                  className="ml-0.5 rounded-full p-0.5 transition hover:bg-surface-3 hover:text-ink"
                  aria-label="Quitar asistente"
                  title="Quitar asistente"
                >
                  <X size={11} />
                </button>
              )}
            </span>
          </div>
        )}

        <Composer
          value={input}
          onChange={setInput}
          onSend={send}
          onStop={stop}
          streaming={streaming}
          disabled={!online && models.length === 0}
          placeholder={`Pregunta a ${activeModelName}…`}
          hint={online ? undefined : 'Ollama no responde. Comprueba que esté en marcha.'}
          documentMode={documentMode}
          onDocumentModeChange={setDocumentMode}
          attachments={attachments}
          uploading={uploading > 0}
          onAddFiles={addFiles}
          onRemoveAttachment={removeAttachment}
        />
      </div>

      <AssistantPanel
        open={showAssistants && assistantLayout === 'panel' && panelOpen}
        assistants={assistants}
        activeKey={activeAssistantKey}
        disabled={streaming}
        onSelect={selectAssistant}
        onManage={() => setAssistantsOpen(true)}
        onClose={() => setPanelOpen(false)}
      />

      <AssistantPalette
        open={showAssistants && assistantLayout === 'command' && paletteOpen}
        assistants={assistants}
        activeKey={activeAssistantKey}
        disabled={streaming}
        onSelect={selectAssistant}
        onManage={() => setAssistantsOpen(true)}
        onClose={() => setPaletteOpen(false)}
      />

      <ChatDialogs
        settingsOpen={settingsOpen}
        conversation={conversation}
        models={models}
        isAdmin={isAdmin}
        defaultModel={defaultModel}
        effectiveModelValue={effectiveModelValue}
        maxUserContext={maxUserContext}
        onCloseSettings={() => setSettingsOpen(false)}
        onSaveSettings={saveSettings}
        usersOpen={usersOpen}
        user={user}
        onCloseUsers={() => setUsersOpen(false)}
        onLayoutChange={(layout) => {
          setAssistantLayout(layout);
          setPaletteOpen(false);
          if (layout === 'panel') setPanelOpen(true);
          void refreshAssistants();
        }}
        assistantsOpen={showAssistants && assistantsOpen}
        assistants={showAssistants ? assistants : []}
        onCloseAssistants={() => setAssistantsOpen(false)}
        onAssistantsChanged={refreshAssistants}
        accountOpen={accountOpen}
        onCloseAccount={() => setAccountOpen(false)}
        pendingDelete={pendingDelete}
        onCloseDelete={() => setPendingDelete(null)}
        onConfirmDelete={confirmDelete}
      />
    </div>
  );
}
