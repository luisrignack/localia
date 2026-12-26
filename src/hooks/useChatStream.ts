import { useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { api, ApiError, streamMessage } from '../lib/api.ts';
import type { Conversation, LiveChunk, Message, ModelStatus } from '../lib/types.ts';

type Push = (message: string, kind?: 'error' | 'success' | 'info') => void;

interface Options {
  push: Push;
  search: string;
  refreshConversations: (q?: string) => Promise<void>;
  loadConversation: (conversationId: string) => Promise<void>;
  setConversation: Dispatch<SetStateAction<Conversation | null>>;
  setMessages: Dispatch<SetStateAction<Message[]>>;
}

export interface StreamBody {
  content?: string;
  regenerate?: boolean;
  document?: 'docx' | 'pptx';
  attachmentIds?: string[];
}

/**
 * Gestiona el streaming SSE de una respuesta, el indicador `live` y la
 * cancelación. También espera a que el servidor persista la respuesta parcial
 * cuando el usuario pulsa «Detener».
 */
export function useChatStream({
  push,
  search,
  refreshConversations,
  loadConversation,
  setConversation,
  setMessages,
}: Options) {
  const [live, setLive] = useState<LiveChunk | null>(null);
  const [modelStatus, setModelStatus] = useState<ModelStatus | null>(null);
  const [streaming, setStreaming] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const streamingRef = useRef(false);
  // Identificador de la última generación o recarga: los sondeos antiguos se descartan.
  const pollRef = useRef(0);

  streamingRef.current = streaming;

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

  const runStream = async (conversationId: string, body: StreamBody) => {
    // Cancela cualquier sondeo pendiente de una detención anterior.
    pollRef.current += 1;
    const controller = new AbortController();
    abortRef.current = controller;
    setStreaming(true);
    setLive({ content: '', thinking: '' });
    setModelStatus(null);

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
              setConversation((current) =>
                current ? { ...current, title: meta.title! } : current,
              );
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
                    : message,
                ),
              );
            }
          },
          onModelStatus: (status) => {
            setModelStatus(status);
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
            setModelStatus(null);
            setMessages((current) => {
              const cleaned = current.filter((message) => !message.id.startsWith('temp-'));
              return done.message
                ? [...cleaned, { ...done.message, document: done.document ?? null }]
                : cleaned;
            });
            if (done.title) {
              setConversation((current) =>
                current
                  ? { ...current, title: done.title, updatedAt: new Date().toISOString() }
                  : current,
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
        controller.signal,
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
          'error',
        );
        setLive(null);
        setModelStatus(null);
        void loadConversation(conversationId);
      }
    } finally {
      if (flushTimer !== null) window.clearTimeout(flushTimer);
      abortRef.current = null;
      setStreaming(false);
      setLive(null);
      setModelStatus(null);
    }
  };

  const stop = () => {
    abortRef.current?.abort();
  };

  return {
    live,
    setLive,
    modelStatus,
    streaming,
    streamingRef,
    abortRef,
    runStream,
    stop,
  };
}
