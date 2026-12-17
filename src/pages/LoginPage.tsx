import { useState, type FormEvent } from 'react';
import { Loader2, LockKeyhole } from 'lucide-react';
import { api, ApiError } from '../lib/api.ts';
import type { User } from '../lib/types.ts';
import { Button } from '../components/ui.tsx';

interface Props {
  setup?: boolean;
  version?: string | null;
  notice?: string;
  onAuthenticated: (user: User) => void;
}

export default function LoginPage({ setup = false, notice, onAuthenticated }: Props) {
  const [setupMode, setSetupMode] = useState(setup);
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [mfa, setMfa] = useState<{
    setupRequired: boolean;
    secret?: string;
    otpauthUrl?: string;
  } | null>(null);
  const [mfaCode, setMfaCode] = useState('');

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError('');

    if (setupMode) {
      if (password.length < 8) return setError('La contraseña debe tener al menos 8 caracteres');
      if (password !== confirm) return setError('Las contraseñas no coinciden');
    }

    setLoading(true);
    try {
      const result = setupMode
        ? await api.setup({
            username: username.trim(),
            password,
            displayName: displayName.trim() || undefined,
          })
        : await api.login(username.trim(), password);
      if (result.mfaRequired) {
        if (result.setupRequired) {
          const data = await api.mfaSetup();
          setMfa({ setupRequired: true, secret: data.secret, otpauthUrl: data.otpauthUrl });
        } else {
          setMfa({ setupRequired: false });
        }
        setMfaCode('');
        return;
      }
      if (result.user) onAuthenticated(result.user);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No se pudo conectar con el servidor');
    } finally {
      setLoading(false);
    }
  };

  const verifyMfa = async (event: FormEvent) => {
    event.preventDefault();
    setError('');
    if (!/^\d{6}$/.test(mfaCode.trim()))
      return setError('Escribe el código de 6 dígitos de tu aplicación');
    setLoading(true);
    try {
      const result = await api.mfaVerify(mfaCode.trim());
      onAuthenticated(result.user);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No se pudo verificar el código');
    } finally {
      setLoading(false);
    }
  };

  const inputClass =
    'h-11 w-full rounded-md border border-line bg-surface px-3 text-[13.5px] text-ink placeholder:text-faint transition focus:border-cyan focus:ring-2 focus:ring-cyan/20 focus:outline-none';
  const labelClass =
    'mb-1.5 flex items-baseline justify-between gap-3 text-[10.5px] font-semibold uppercase tracking-[0.09em] text-muted';

  return (
    <div className="flex min-h-dvh flex-col bg-canvas px-5 py-6 sm:px-10 sm:py-9">
      <header className="flex items-center justify-between gap-4">
        <img src="/brand/etecsa-logo.png" alt="ETECSA" className="h-8 w-auto dark:hidden" />
        <img
          src="/brand/etecsa-logo-dark.png"
          alt="ETECSA"
          className="hidden h-8 w-auto dark:block"
        />
        <span className="rounded-full border border-line px-2.5 py-0.5 text-[11px] text-faint">
          Red local
        </span>
      </header>

      <div className="flex flex-1 items-center">
        <div className="mx-auto grid w-full max-w-5xl gap-10 py-10 lg:grid-cols-[1.15fr_0.85fr] lg:items-center lg:gap-20 lg:py-0">
          <div className="max-w-xl">
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-accent">
              IA Local
            </p>
            <h1 className="mt-3 text-[36px] font-semibold leading-[1.03] tracking-[-0.035em] text-ink-soft sm:text-[46px]">
              {mfa ? (
                <>
                  Verifica
                  <br />
                  tu <span className="text-accent">identidad</span>
                </>
              ) : setupMode ? (
                <>
                  Crea la cuenta
                  <br />
                  de <span className="text-accent">administrador</span>
                </>
              ) : (
                <>
                  Accede a
                  <br />
                  <span className="text-accent">IA Local</span>
                </>
              )}
            </h1>
            <span className="mt-5 block h-[3px] w-11 rounded-full bg-cyan" aria-hidden="true" />
            <p className="mt-5 max-w-[36ch] text-[14px] leading-relaxed text-muted">
              {mfa
                ? 'Los administradores deben confirmar el acceso con un código TOTP de su aplicación de autenticación.'
                : setupMode
                  ? 'Es el primer arranque de la plataforma. Esta cuenta tendrá permisos de administración.'
                  : 'Modelos de lenguaje que se ejecutan dentro de la red de ETECSA. Las conversaciones no salen de la infraestructura.'}
            </p>
          </div>

          {mfa ? (
            <form
              onSubmit={verifyMfa}
              noValidate
              className="w-full max-w-[340px] justify-self-start lg:justify-self-center"
            >
              {mfa.setupRequired && (
                <div className="mb-4 rounded-md border border-line bg-surface-2/60 p-3 text-[12.5px] leading-relaxed text-muted">
                  <p className="font-medium text-ink">
                    Configura tu aplicación de autenticación (TOTP)
                  </p>
                  <p className="mt-1">
                    Añade esta cuenta en Google Authenticator, FreeOTP o similar e introduce el
                    código de 6 dígitos.
                  </p>
                  {mfa.secret && (
                    <p
                      className="mt-2 break-all rounded-sm bg-surface px-2 py-1.5 font-mono text-[12px] text-ink"
                      aria-label="Secreto TOTP"
                    >
                      {mfa.secret}
                    </p>
                  )}
                  {mfa.otpauthUrl && (
                    <p className="mt-2 break-all text-[10.5px] text-faint">
                      URI otpauth: {mfa.otpauthUrl}
                    </p>
                  )}
                </div>
              )}
              <label className="block">
                <span className={labelClass}>Código de verificación</span>
                <input
                  value={mfaCode}
                  onChange={(event) =>
                    setMfaCode(event.target.value.replace(/\D/g, '').slice(0, 6))
                  }
                  className={inputClass}
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  autoFocus
                  required
                  minLength={6}
                  maxLength={6}
                  placeholder="000000"
                />
              </label>
              {error && (
                <p
                  className="mt-3.5 rounded-sm bg-danger/10 px-3 py-2 text-[12.5px] leading-relaxed text-danger"
                  role="alert"
                >
                  {error}
                </p>
              )}
              <Button
                type="submit"
                variant="primary"
                className="mt-5 h-11 w-full justify-center text-[14px]"
                disabled={loading}
              >
                {loading ? (
                  <Loader2 size={16} className="animate-spin" />
                ) : (
                  <LockKeyhole size={15} />
                )}
                Verificar y entrar
              </Button>
              <p className="mt-3 text-center text-[11.5px] text-faint">
                <button
                  type="button"
                  className="hover:text-ink"
                  onClick={() => {
                    setMfa(null);
                    setMfaCode('');
                    setPassword('');
                    setError('');
                  }}
                >
                  Volver a iniciar sesión
                </button>
              </p>
            </form>
          ) : (
            <form
              onSubmit={submit}
              noValidate
              className="w-full max-w-[340px] justify-self-start lg:justify-self-center"
            >
              <label className="block">
                <span className={labelClass}>Usuario</span>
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
              </label>

              {setupMode && (
                <label className="mt-3.5 block">
                  <span className={labelClass}>
                    Nombre visible
                    <span className="font-normal normal-case tracking-normal text-faint">
                      opcional
                    </span>
                  </span>
                  <input
                    value={displayName}
                    onChange={(event) => setDisplayName(event.target.value)}
                    className={inputClass}
                    autoComplete="name"
                    maxLength={60}
                    placeholder="Tu nombre"
                  />
                </label>
              )}

              <label className="mt-3.5 block">
                <span className={labelClass}>
                  Contraseña
                  {setupMode && (
                    <span className="font-normal normal-case tracking-normal text-faint">
                      mínimo 8 caracteres
                    </span>
                  )}
                </span>
                <input
                  type="password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  className={inputClass}
                  autoComplete={setupMode ? 'new-password' : 'current-password'}
                  required
                  minLength={setupMode ? 8 : 1}
                />
              </label>

              {setupMode && (
                <label className="mt-3.5 block">
                  <span className={labelClass}>Repetir contraseña</span>
                  <input
                    type="password"
                    value={confirm}
                    onChange={(event) => setConfirm(event.target.value)}
                    className={inputClass}
                    autoComplete="new-password"
                    required
                  />
                </label>
              )}

              {notice && !error && (
                <p
                  className="mt-3.5 rounded-sm bg-accent-soft px-3 py-2 text-[12.5px] text-accent"
                  role="status"
                >
                  {notice}
                </p>
              )}

              {error && (
                <p
                  className="mt-3.5 rounded-sm bg-danger/10 px-3 py-2 text-[12.5px] leading-relaxed text-danger"
                  role="alert"
                >
                  {error}
                </p>
              )}

              <Button
                type="submit"
                variant="primary"
                className="mt-5 h-11 w-full justify-center text-[14px]"
                disabled={loading}
              >
                {loading ? (
                  <Loader2 size={16} className="animate-spin" />
                ) : (
                  <LockKeyhole size={15} />
                )}
                {setupMode ? 'Crear administrador' : 'Entrar'}
              </Button>

              <p className="mt-3 text-center text-[11.5px] text-faint">
                {setupMode ? (
                  <button
                    type="button"
                    className="hover:text-ink"
                    onClick={() => {
                      setSetupMode(false);
                      setError('');
                      setConfirm('');
                    }}
                  >
                    Ya hay una cuenta configurada: volver al inicio de sesión
                  </button>
                ) : (
                  <>
                    Las cuentas las crea un administrador ·{' '}
                    <button
                      type="button"
                      className="hover:text-ink"
                      onClick={() => {
                        setSetupMode(true);
                        setError('');
                      }}
                    >
                      Primer arranque
                    </button>
                  </>
                )}
              </p>
            </form>
          )}
        </div>
      </div>

      <footer className="flex flex-col gap-1 text-[11px] text-faint sm:flex-row sm:items-center sm:justify-between">
        <span>Plataforma interna de ETECSA</span>
        <span>Todo se ejecuta en tu red local</span>
      </footer>
    </div>
  );
}
