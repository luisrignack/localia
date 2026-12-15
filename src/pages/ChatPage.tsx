import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import type { AttachmentMeta, Conversation, LiveChunk, Message, ModelInfo, User } from '../lib/types.ts';
import type { PromptCard } from '../lib/prompts.ts';
import { api, ApiError, streamMessage } from '../lib/api.ts';
import { downloadUrl, conversationLabel } from '../lib/format.ts';
import { greetingFor, pickWelcomeQuestion, readRecentQuestions, rememberQuestion } from '../lib/greeting.ts';
import { buildShareMailto } from '../lib/share.ts';
import { useToast } from '../lib/toast.tsx';
import Sidebar from '../components/Sidebar.tsx';
import TopBar from '../components/TopBar.tsx';
import Composer, { type DocumentMode } from '../components/Composer.tsx';
import { AssistantMessageItem, LiveAssistantMessage, UserMessageItem } from '../components/Message.tsx';
import SettingsDialog from '../components/SettingsDialog.tsx';
import UsersDialog from '../components/UsersDialog.tsx';
import AccountDialog from '../components/AccountDialog.tsx';
import Modal from '../components/Modal.tsx';
import { Button } from '../components/ui.tsx';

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
  const isAdmin = user.role === 'admin';
  const [online, setOnline] = useState(false);
  const [model, setModel] = useState(() => localStorage.getItem('localia.model') ?? '');
  const [search, setSearch] = useState('');
  const [input, setInput] = useState('');
  const [documentMode, setDocumentMode] = useState<DocumentMode>(null);
  const [attachments, setAttachments] = useState<AttachmentMeta[]>([]);
  const [uploading, setUploading] = useState(0);
  const [live, setLive] = useState<LiveChunk | null>(null);
  const [streaming, setStreaming] = useState(false);
  const [loading, setLoading] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [historyCollapsed, setHistoryCollapsed] = useState(false);
  const [historyTouched, setHistoryTouched] = useState(false);

  const [welcomeQuestion, setWelcomeQuestion] = useState<string | null>(null);
  const [historyReady, setHistoryReady] = useState(false);

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [usersOpen, setUsersOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<Conversation | null>(null);

  const scrollRef = useRef<HTMLElement>(null);
  const pinnedRef = useRef(true);
  const abortRef = useRef<AbortController | null>(null);
  const streamingRef = useRef(false);
  const loadAbortRef = useRef<AbortController | null>(null);
  // Identificador de la última generación o recarga: los sondeos antiguos se descartan.
  const pollRef = useRef(0);

  streamingRef.current = streaming;

  /* --------------------------- modelos --------------------------- */

  const loadModels = useCallback(async () => {
    try {
      const data = await api.models();
      setOnline(data.online);
      setModels(data.models);
      if (data.defaultModel) setDefaultModel(data.defaultModel);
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
  }, [loadModels]);

  useEffect(() => {
    if (isAdmin && model) localStorage.setItem('localia.model', model);
  }, [isAdmin, model]);

  /* ------------------------ conversaciones ----------------------- */

  const refreshConversations = useCallback(
    async (q = '') => {
      try {
        const data = await api.conversations(q);
        setConversations(data.conversations);
      } catch {
        /* silencioso: se reintenta al navegar */
      } finally {
        // Saber si hay historial antes de elegir el saludo de bienvenida.
        setHistoryReady(true);
      }
    },
    []
  );

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void refreshConversations(search);
    }, search ? 220 : 0);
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
    [navigate, push]
  );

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

  /**
   * Tras detener una generación, el servidor guarda lo producido. En vez de
   * esperar un tiempo fijo, se consulta la conversación hasta que termina en
   * una respuesta del asistente.
   */
  const waitForStoppedMessage = async (conversationId: string) => {
    const generation = ++pollRef.current;

    for (let attempt = 0; attempt < 10; attempt += 1) {
      try {
        const data = await api.conversation(conversationId);
        if (pollRef.current !== generation) return;
        const last = data.messages[data.messages.length - 1];
        if (last?.role === 'assistant') {
          setConversation(data.conversation);
          setMessages(data.messages);
          break;
        }
      } catch {
        /* el servidor aún no responde; se reintenta */
      }
      if (attempt < 9) {
        await new Promise((resolve) => window.setTimeout(resolve, 300));
      }
    }

    if (pollRef.current === generation) void refreshConversations(search);
  };

  const runStream = async (
    conversationId: string,
    body: {
      content?: string;
      regenerate?: boolean;
      document?: 'docx' | 'pptx';
      attachmentIds?: string[];
    }
  ) => {
    // Cancela cualquier sondeo pendiente de una detención anterior.
    pollRef.current += 1;
    const controller = new AbortController();
    abortRef.current = controller;
    setStreaming(true);
    setLive({ content: '', thinking: '' });

    const acc = { content: '', thinking: '' };
    let flushTimer: number | null = null;
    let sawError = false;

    const flush = () => {
      flushTimer = null;
      setLive({ ...acc });
    };
    const schedule = () => {
      if (flushTimer === null) flushTimer = window.setTimeout(flush, 70);
    };

    try {
      await streamMessage(
        conversationId,
        body,
        {
          onMeta: (meta) => {
            if (meta.title) {
              setConversation((current) => (current ? { ...current, title: meta.title } : current));
            }
            if (meta.numCtx) {
              push(`Se amplió el contexto a ${meta.numCtx} tokens para leer el archivo`, 'success');
            }
            if (meta.userMessage) {
              const real = meta.userMessage;
              setMessages((current) =>
                current.map((message) =>
                  message.id.startsWith('temp-')
                    ? {
                        ...real,
                        attachments: meta.attachments?.length
                          ? meta.attachments
                          : message.attachments,
                      }
                    : message
                )
              );
            }
          },
          onThinking: (text) => {
            acc.thinking += text;
            schedule();
          },
          onToken: (text) => {
            acc.content += text;
            schedule();
          },
          onDone: (done) => {
            if (flushTimer !== null) window.clearTimeout(flushTimer);
            setLive(null);
            setMessages((current) => {
              const cleaned = current.filter((message) => !message.id.startsWith('temp-'));
              return done.message
                ? [...cleaned, { ...done.message, document: done.document ?? null }]
                : cleaned;
            });
            if (done.title) {
              setConversation((current) =>
                current ? { ...current, title: done.title, updatedAt: new Date().toISOString() } : current
              );
            }
            if (done.failed && !sawError) push(done.failed, 'error');
            if (done.documentError) push(done.documentError, 'error');
            void refreshConversations(search);
          },
          onError: (message) => {
            sawError = true;
            push(message, 'error');
          },
        },
        controller.signal
      );
    } catch (err) {
      if ((err as Error).name === 'AbortError') {
        // El servidor guarda lo generado hasta el momento.
        void waitForStoppedMessage(conversationId);
      } else {
        push(
          err instanceof ApiError
            ? err.message
            : 'Se cortó la conexión con el servidor. Comprueba que siga encendido y vuelve a intentarlo.',
          'error'
        );
        setLive(null);
        void loadConversation(conversationId);
      }
    } finally {
      if (flushTimer !== null) window.clearTimeout(flushTimer);
      abortRef.current = null;
      setStreaming(false);
      setLive(null);
    }
  };

  const addFiles = async (files: File[]) => {
    let total = attachments.length;
    for (const file of files) {
      if (total >= 5) {
        push('Máximo 5 archivos por mensaje', 'error');
        break;
      }
      const isImage = file.type.startsWith('image/') || /\.(png|jpe?g|jfif|webp|gif)$/i.test(file.name);
      if (file.size > (isImage ? 10 * 1024 * 1024 : 15 * 1024 * 1024)) {
        push(`${file.name} supera ${isImage ? 'los 10 MB' : 'los 15 MB'}`, 'error');
        continue;
      }
      setUploading((count) => count + 1);
      try {
        const attachment = await api.uploadFile(file);
        total += 1;
        setAttachments((current) => [...current, attachment]);
        if (attachment.truncated) {
          push(`${file.name}: es muy largo, se leerá solo el comienzo`, 'error');
        }
      } catch (err) {
        push(
          err instanceof ApiError ? `${file.name}: ${err.message}` : `${file.name}: no se pudo subir`,
          'error'
        );
      } finally {
        setUploading((count) => count - 1);
      }
    }
  };

  const removeAttachment = (attachmentId: string) => {
    setAttachments((current) => current.filter((attachment) => attachment.id !== attachmentId));
    void api.deleteAttachment(attachmentId).catch(() => undefined);
  };

  const send = async () => {
    const pending = attachments;
    const typed = input.trim();
    const hasOnlyImages = pending.length > 0 && pending.every((a) => a.kind === 'png' || a.kind === 'jpg' || a.kind === 'webp' || a.kind === 'gif');
    const text = typed || (hasOnlyImages ? 'Mira esta imagen y dime qué ves.' : pending.length ? 'Analiza el archivo adjunto.' : '');
    if (!text || streaming || uploading > 0) return;

    if (pending.some((a) => a.kind === 'png' || a.kind === 'jpg' || a.kind === 'webp' || a.kind === 'gif')) {
      const active = models.find((m) => m.name === effectiveModelValue);
      if (active && (active.capabilities ?? []).length > 0 && !active.capabilities.includes('vision')) {
        push('El modelo seleccionado no puede ver imágenes. Cambia a un modelo con visión, como gemma4:e2b-it-qat.', 'error');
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
        const created = await api.createConversation({ model: effectiveModelValue || models[0].name });
        target = created.conversation;
        setConversation(target);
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

  const convertMessage = async (message: Message, kind: 'docx' | 'pptx') => {
    if (!conversation) return;
    try {
      const data = await api.convertMessageDocument(conversation.id, message.id, kind);
      setMessages((current) =>
        current.map((item) => (item.id === message.id ? { ...item, document: data.document } : item))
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

  const stop = () => {
    abortRef.current?.abort();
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
      const textarea = document.querySelector<HTMLTextAreaElement>('textarea[aria-label="Mensaje"]');
      textarea?.focus();
      textarea?.setSelectionRange(prompt.length, prompt.length);
    });
  };

  const newChat = () => {
    if (streaming) return;
    setSidebarOpen(false);
    navigate('/');
    setConversation(null);
    setMessages([]);
    setInput('');
    setAttachments([]);
    // Nuevo acceso a la bienvenida: rota la pregunta.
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
        current.map((item) => (item.id === target.id ? { ...item, title: data.conversation.title } : item))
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
        current.map((item) => (item.id === target.id ? { ...item, pinned: data.conversation.pinned } : item))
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
        current.map((item) => (item.id === target.id ? data.conversation : item))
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
        current.map((item) => (item.id === target.id ? data.conversation : item))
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
    if (!isAdmin) return;
    setModel(next);
    if (!conversation) return;
    try {
      const data = await api.updateConversation(conversation.id, { model: next });
      setConversation(data.conversation);
    } catch (err) {
      push(err instanceof ApiError ? err.message : 'No se pudo cambiar el modelo', 'error');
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

      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar
          conversation={conversation}
          models={models}
          model={effectiveModelValue}
          canChangeModel={isAdmin}
          defaultModel={defaultModel}
          online={online}
          streaming={streaming}
          sidebarCollapsed={historyCollapsed}
          onOpenSidebar={openHistory}
          onModelChange={changeModel}
          onRenameTitle={(title) => conversation && rename(conversation, title)}
          onOpenSettings={() => setSettingsOpen(true)}
          onExport={exportConversation}
        />

        <main ref={scrollRef} onScroll={onScroll} className="flex-1 overflow-y-auto">
          <div className="mx-auto w-full max-w-3xl px-4 py-4 sm:px-6">
            {showEmpty && (
              <div className="flex min-h-[calc(100dvh-250px)] flex-col items-center justify-center px-2 py-8">
                <div className="w-full max-w-[720px]">
                  <div className="text-center">
                    <p className="text-[10.5px] font-semibold uppercase tracking-[0.16em] text-accent">
                      {greetingFor(new Date())}
                      {user.displayName ? `, ${user.displayName}` : ''}
                    </p>
                    <h1 className="mx-auto mt-3 max-w-[24ch] text-[26px] font-semibold leading-[1.15] tracking-[-0.025em] sm:text-[32px]">
                      {welcomeQuestion ?? '¿En qué estás pensando?'}
                    </h1>
                    <p className="mt-3 text-[13px] text-muted">
                      Conectado a <span className="font-medium text-ink-soft">{activeModelName}</span> en la red local
                      de ETECSA.
                    </p>
                  </div>

                  <div className="mt-8 grid w-full grid-cols-1 gap-2.5 sm:grid-cols-3">
                    {prompts.map((card) => (
                      <button
                        key={card.id}
                        type="button"
                        onClick={() => choosePrompt(card.prompt)}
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
                </div>
              </div>
            )}

            {loading && (
              <div className="flex justify-center py-10 text-[13px] text-muted">Cargando conversación…</div>
            )}

            {!loading &&
              messages.map((message, index) =>
                message.role === 'user' ? (
                  <UserMessageItem key={message.id} message={message} />
                ) : (
                  <AssistantMessageItem
                    key={message.id}
                    message={message}
                    isLast={index === messages.length - 1}
                    busy={streaming}
                    onRegenerate={regenerate}
                    onConvert={convertMessage}
                  />
                )
              )}

            {live && (
              <LiveAssistantMessage
                content={live.content}
                thinking={live.thinking}
                model={activeModelName}
                streaming={streaming}
              />
            )}
          </div>
        </main>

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

      <SettingsDialog
        open={settingsOpen}
        conversation={conversation}
        models={models}
        canChangeModel={isAdmin}
        fixedModel={defaultModel || effectiveModelValue}
        onClose={() => setSettingsOpen(false)}
        onSave={saveSettings}
      />
      <UsersDialog open={usersOpen} currentUser={user} onClose={() => setUsersOpen(false)} />
      <AccountDialog open={accountOpen} onClose={() => setAccountOpen(false)} />

      <Modal
        open={Boolean(pendingDelete)}
        onClose={() => setPendingDelete(null)}
        title="Eliminar conversación"
        description="Esta acción no se puede deshacer."
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setPendingDelete(null)}>
              Cancelar
            </Button>
            <Button
              variant="primary"
              className="bg-danger text-white hover:bg-danger/90"
              onClick={confirmDelete}
            >
              Eliminar
            </Button>
          </>
        }
      >
        <p className="text-[13.5px] text-ink-soft">
          Se eliminará <strong className="font-semibold">{pendingDelete?.title || 'esta conversación'}</strong> y todos
          sus mensajes.
        </p>
      </Modal>
    </div>
  );
}
