import { useState, type FormEvent } from 'react';
import { Loader2, LockKeyhole } from 'lucide-react';
import { api, ApiError } from '../lib/api.ts';
import type { User } from '../lib/types.ts';
import { Button, Field } from '../components/ui.tsx';

interface Props {
  setup: boolean;
  appName: string;
  version: string | null;
  onAuthenticated: (user: User) => void;
}

export default function LoginPage({ setup, appName, version, onAuthenticated }: Props) {
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError('');

    if (setup) {
      if (password.length < 8) return setError('La contraseña debe tener al menos 8 caracteres');
      if (password !== confirm) return setError('Las contraseñas no coinciden');
    }

    setLoading(true);
    try {
      const result = setup
        ? await api.setup({ username: username.trim(), password, displayName: displayName.trim() || undefined })
        : await api.login(username.trim(), password);
      onAuthenticated(result.user);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No se pudo conectar con el servidor');
    } finally {
      setLoading(false);
    }
  };

  const inputClass =
    'h-9.5 w-full rounded-sm border border-line bg-surface px-3 text-[13.5px] text-ink placeholder:text-faint transition focus:border-cyan focus:ring-2 focus:ring-cyan/20 focus:outline-none';

  return (
    <div className="relative flex min-h-dvh items-center justify-center overflow-hidden bg-surface-2 px-4 py-10">
      <img
        src="/brand/etecsa-mark.png"
        alt=""
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-24 -right-20 w-[340px] opacity-[0.05] dark:hidden"
      />
      <img
        src="/brand/etecsa-mark-dark.png"
        alt=""
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-24 -right-20 hidden w-[340px] opacity-[0.08] dark:block"
      />

      <div className="relative w-full max-w-[380px]">
        <div className="mb-7 flex flex-col items-center gap-4 text-center">
          <img src="/brand/etecsa-logo.png" alt="ETECSA" className="h-10 w-auto dark:hidden" />
          <img src="/brand/etecsa-logo-dark.png" alt="ETECSA" className="hidden h-10 w-auto dark:block" />
          <div>
            <h1 className="text-[22px] font-semibold tracking-[-0.02em]">{appName}</h1>
            <p className="mt-0.5 text-[13px] text-muted">
              {setup ? 'Crea la cuenta de administrador para empezar' : 'Asistente de inteligencia artificial de ETECSA'}
            </p>
          </div>
        </div>

        <form
          onSubmit={submit}
          className="rounded-xl border border-line bg-surface p-5 shadow-[var(--shadow-soft)]"
          noValidate
        >
          <div className="space-y-4">
            <Field label="Usuario">
              <input
                value={username}
                onChange={(event) => setUsername(event.target.value)}
                className={inputClass}
                autoComplete="username"
                autoFocus
                required
                minLength={3}
                maxLength={32}
                placeholder="tu.usuario"
              />
            </Field>

            {setup && (
              <Field label="Nombre visible" hint="opcional">
                <input
                  value={displayName}
                  onChange={(event) => setDisplayName(event.target.value)}
                  className={inputClass}
                  autoComplete="name"
                  maxLength={60}
                  placeholder="Tu nombre"
                />
              </Field>
            )}

            <Field label="Contraseña" hint={setup ? 'mínimo 8 caracteres' : undefined}>
              <input
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                className={inputClass}
                autoComplete={setup ? 'new-password' : 'current-password'}
                required
                minLength={setup ? 8 : 1}
              />
            </Field>

            {setup && (
              <Field label="Repetir contraseña">
                <input
                  type="password"
                  value={confirm}
                  onChange={(event) => setConfirm(event.target.value)}
                  className={inputClass}
                  autoComplete="new-password"
                  required
                />
              </Field>
            )}

            {error && (
              <p className="rounded-sm bg-danger/10 px-3 py-2 text-[12.5px] text-danger" role="alert">
                {error}
              </p>
            )}

            <Button type="submit" variant="primary" className="h-10 w-full justify-center" disabled={loading}>
              {loading ? <Loader2 size={16} className="animate-spin" /> : <LockKeyhole size={15} />}
              {setup ? 'Crear administrador' : 'Entrar'}
            </Button>
          </div>
        </form>

        <p className="mt-4 text-center text-[11.5px] text-faint">
          {version ? `Ollama ${version} · ` : ''}
          Plataforma interna de ETECSA · Todo se ejecuta en tu red local.
        </p>
      </div>
    </div>
  );
}
