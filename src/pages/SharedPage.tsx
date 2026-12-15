import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Lock } from 'lucide-react';
import { api, ApiError } from '../lib/api.ts';
import type { Message } from '../lib/types.ts';
import { formatClock, formatDate } from '../lib/format.ts';
import Markdown from '../components/Markdown.tsx';
import Thinking from '../components/Thinking.tsx';
import { Spinner } from '../components/ui.tsx';

interface SharedPayload {
  conversation: {
    title: string;
    model: string;
    createdAt: string;
    updatedAt: string;
  };
  messages: Message[];
}

export default function SharedPage() {
  const { token = '' } = useParams<{ token: string }>();
  const [data, setData] = useState<SharedPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    setData(null);

    api
      .sharedConversation(token, controller.signal)
      .then((payload) => setData(payload))
      .catch((err) => {
        if (controller.signal.aborted) return;
        setError(
          err instanceof ApiError && err.status === 404
            ? 'Este enlace no existe, venció o fue revocado.'
            : 'No se pudo cargar la conversación compartida.'
        );
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [token]);

  return (
    <div className="min-h-dvh bg-canvas">
      <header className="sticky top-0 z-30 flex h-[52px] items-center gap-2 border-b border-line bg-canvas/85 px-4 backdrop-blur-md">
        <Link
          to="/"
          className="flex items-center gap-2 rounded-sm px-1 py-1 transition hover:bg-surface-2"
        >
          <img
            src="/brand/etecsa-mark.png"
            alt="ETECSA"
            className="h-7 w-7 object-contain dark:hidden"
          />
          <img
            src="/brand/etecsa-mark-dark.png"
            alt="ETECSA"
            className="hidden h-7 w-7 object-contain dark:block"
          />
          <span className="text-[14px] font-semibold tracking-[-0.01em]">IA Local</span>
          <span className="hidden text-[9px] font-semibold uppercase tracking-[0.18em] text-faint sm:inline">
            ETECSA
          </span>
        </Link>
        <span className="rounded-full border border-line px-2.5 py-0.5 text-[11px] text-muted">
          Conversación compartida
        </span>
        <span className="ml-auto inline-flex items-center gap-1 text-[11.5px] text-faint">
          <Lock size={12} /> Solo lectura
        </span>
      </header>

      <main className="mx-auto w-full max-w-3xl px-4 py-6 sm:px-6 sm:py-8">
        {loading && (
          <div className="flex items-center justify-center gap-2 py-20 text-[13px] text-muted">
            <Spinner /> Cargando conversación…
          </div>
        )}

        {!loading && error && (
          <div className="mx-auto max-w-md py-20 text-center">
            <h1 className="text-[20px] font-semibold tracking-[-0.01em]">Enlace no disponible</h1>
            <p className="mt-2 text-[13.5px] leading-relaxed text-muted">{error}</p>
            <Link
              to="/"
              className="mt-6 inline-flex items-center gap-1.5 rounded-sm border border-line bg-surface px-3.5 py-2 text-[13px] font-medium text-ink-soft transition hover:border-line-strong hover:bg-surface-2 hover:text-ink"
            >
              <ArrowLeft size={14} /> Ir a IA Local
            </Link>
          </div>
        )}

        {!loading && data && (
          <>
            <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-faint">
              Conversación
            </p>
            <h1 className="mt-1 text-[25px] font-semibold leading-tight tracking-[-0.02em] sm:text-[28px]">
              {data.conversation.title || 'Conversación sin título'}
            </h1>
            <p className="mt-1.5 text-[12.5px] text-muted">
              {data.conversation.model} · {formatDate(data.conversation.updatedAt)}
            </p>

            <div className="mt-5 border-t border-line pt-1">
              {data.messages.length === 0 && (
                <p className="py-8 text-center text-[13px] text-muted">Esta conversación está vacía.</p>
              )}

              {data.messages.map((message) =>
                message.role === 'user' ? (
                  <div key={message.id} className="anim-in flex justify-end py-3">
                    <div className="max-w-[85%] whitespace-pre-wrap break-words rounded-[16px] rounded-br-[6px] border border-line bg-surface-2 px-4 py-2.5 text-[14.5px] text-ink">
                      {message.content}
                    </div>
                  </div>
                ) : (
                  <div key={message.id} className="anim-in py-3">
                    <div className="mb-1.5 flex items-center gap-2">
                      <span className="grid h-7 w-7 place-items-center rounded-full bg-accent-soft">
                        <img
                          src="/brand/etecsa-mark.png"
                          alt=""
                          className="h-[18px] w-[18px] object-contain dark:hidden"
                          aria-hidden="true"
                        />
                        <img
                          src="/brand/etecsa-mark-dark.png"
                          alt=""
                          className="hidden h-[18px] w-[18px] object-contain dark:block"
                          aria-hidden="true"
                        />
                      </span>
                      <span className="text-[12.5px] font-medium text-ink-soft">
                        {message.model ?? data.conversation.model}
                      </span>
                      <span className="text-[11.5px] text-faint">{formatClock(message.createdAt)}</span>
                    </div>
                    <div className="pl-[34px]">
                      <Thinking text={message.thinking} streaming={false} />
                      <Markdown content={message.content} />
                    </div>
                  </div>
                )
              )}
            </div>

            <footer className="mt-10 border-t border-line pt-4 text-center text-[11.5px] text-faint">
              Compartido desde{' '}
              <Link to="/" className="text-accent transition hover:underline">
                IA Local
              </Link>{' '}
              · ETECSA · Enlace público de solo lectura
            </footer>
          </>
        )}
      </main>
    </div>
  );
}
