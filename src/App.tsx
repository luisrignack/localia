import { useCallback, useEffect, useRef, useState } from 'react';
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { api, UNAUTHORIZED_EVENT } from './lib/api.ts';
import type { User } from './lib/types.ts';
import { nextPromptBatch, type PromptCard } from './lib/prompts.ts';
import LoginPage from './pages/LoginPage.tsx';
import ChatPage from './pages/ChatPage.tsx';
import SharedPage from './pages/SharedPage.tsx';
import { Spinner } from './components/ui.tsx';

interface State {
  loading: boolean;
  setup: boolean;
  user: User | null;
  appName: string;
  version: string | null;
}

export default function App() {
  const location = useLocation();
  const navigate = useNavigate();
  const [state, setState] = useState<State>({
    loading: true,
    setup: false,
    user: null,
    appName: 'IA Local',
    version: null,
  });
  const [prompts, setPrompts] = useState<PromptCard[]>([]);
  const [authMessage, setAuthMessage] = useState('');
  const promptUserRef = useRef<string | null>(null);

  // Cada entrada al sistema avanza el cursor de sugerencias del usuario.
  const enter = useCallback((user: User) => {
    if (promptUserRef.current === user.id) return;
    promptUserRef.current = user.id;
    setPrompts(nextPromptBatch(user.id));
  }, []);

  const leave = useCallback(() => {
    promptUserRef.current = null;
    setPrompts([]);
  }, []);

  const load = useCallback(async () => {
    try {
      const status = await api.status();
      const user = status.authenticated ? (status.user ?? null) : null;
      setState({
        loading: false,
        setup: status.setupRequired ?? false,
        user,
        appName: status.appName ?? 'IA Local',
        version: status.version ?? null,
      });
      if (user) enter(user);
      else leave();
    } catch {
      setState((current) => ({ ...current, loading: false }));
    }
  }, [enter, leave]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const onUnauthorized = () => {
      setState((current) => {
        // Solo muestra el mensaje si había una sesión activa.
        if (current.user) setAuthMessage('Tu sesión se cerró. Vuelve a entrar.');
        return { ...current, user: null };
      });
      leave();
    };
    window.addEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
    return () => window.removeEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
  }, [leave]);

  // Los enlaces compartidos son públicos y no pasan por la pantalla de acceso.
  if (location.pathname.startsWith('/s/')) {
    return (
      <Routes>
        <Route path="/s/:token" element={<SharedPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    );
  }

  if (state.loading) {
    return (
      <div className="flex h-dvh flex-col items-center justify-center gap-3 text-muted">
        <span className="grid h-11 w-11 place-items-center rounded-xl bg-accent text-[15px] font-bold text-on-accent">
          IA
        </span>
        <span className="flex items-center gap-2 text-[13px]">
          <Spinner /> Cargando…
        </span>
      </div>
    );
  }

  if (!state.user) {
    return (
      <LoginPage
        setup={state.setup}
        version={state.version}
        notice={authMessage}
        onAuthenticated={(user) => {
          setAuthMessage('');
          setState((current) => ({ ...current, user, setup: false }));
          enter(user);
          // Cada entrada al sistema aterriza en una conversación nueva; las
          // anteriores siguen disponibles desde el historial.
          navigate('/', { replace: true });
        }}
      />
    );
  }

  const logout = () => {
    setState((current) => ({ ...current, user: null }));
    leave();
    navigate('/', { replace: true });
  };

  return (
    <Routes>
      <Route
        path="/"
        element={<ChatPage user={state.user} prompts={prompts} onLogout={logout} />}
      />
      <Route
        path="/c/:id"
        element={<ChatPage user={state.user} prompts={prompts} onLogout={logout} />}
      />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
