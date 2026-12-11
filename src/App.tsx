import { useCallback, useEffect, useState } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { api, UNAUTHORIZED_EVENT } from './lib/api.ts';
import type { User } from './lib/types.ts';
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
  const [state, setState] = useState<State>({
    loading: true,
    setup: false,
    user: null,
    appName: 'IA Local',
    version: null,
  });

  const load = useCallback(async () => {
    try {
      const status = await api.status();
      setState({
        loading: false,
        setup: status.setupRequired,
        user: status.authenticated ? status.user : null,
        appName: status.appName,
        version: status.version,
      });
    } catch {
      setState((current) => ({ ...current, loading: false }));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const onUnauthorized = () => setState((current) => ({ ...current, user: null }));
    window.addEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
    return () => window.removeEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
  }, []);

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
        appName={state.appName}
        version={state.version}
        onAuthenticated={(user) => setState((current) => ({ ...current, user, setup: false }))}
      />
    );
  }

  return (
    <Routes>
      <Route path="/" element={<ChatPage user={state.user} onLogout={() => setState((c) => ({ ...c, user: null }))} />} />
      <Route
        path="/c/:id"
        element={<ChatPage user={state.user} onLogout={() => setState((c) => ({ ...c, user: null }))} />}
      />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
