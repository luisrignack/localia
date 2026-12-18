import { useState, type FormEvent } from 'react';
import { Loader2, LockKeyhole, Moon, Sun } from 'lucide-react';
import { api, ApiError } from '../lib/api.ts';
import type { User } from '../lib/types.ts';
import { useTheme } from '../lib/theme.tsx';

interface Props {
  setup?: boolean;
  version?: string | null;
  notice?: string;
  onAuthenticated: (user: User) => void;
}

export default function LoginPage({ setup = false, version, notice, onAuthenticated }: Props) {
  const { theme, toggle } = useTheme();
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

  return (
    <div className="login-shell">
      <aside className="login-rail" aria-label="Marca IA Local">
        <img src="/brand/etecsa-mark-dark.png" alt="ETECSA" className="login-rail-mark" />
        <span className="login-rail-text">IA Local · ETECSA</span>
        <div className="login-rail-bottom">
          <button
            type="button"
            className="login-rail-theme"
            onClick={toggle}
            aria-label={theme === 'dark' ? 'Cambiar a tema claro' : 'Cambiar a tema oscuro'}
            title={theme === 'dark' ? 'Cambiar a tema claro' : 'Cambiar a tema oscuro'}
          >
            {theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
          </button>
          <div className="login-rail-dots" aria-hidden="true">
            <i />
            <i />
            <i />
          </div>
        </div>
      </aside>

      <main className="login-main">
        <div className="login-body">
          <section className="login-copy">
            <div>
              <h1 className="login-title">
                Tu red.
                <br />
                <em>Tus modelos.</em>
                <br />
                Tus datos.
              </h1>
              <p className="login-lead">
                Una plataforma de IA que vive dentro de ETECSA. Nada viaja fuera de la
                infraestructura.
              </p>
            </div>
            <div className="login-meta">
              <span>Plataforma interna de ETECSA</span>
              <span>Sin internet</span>
              <span>{version ? `Localia ${version}` : 'Red local'}</span>
            </div>
          </section>

          <section className="login-panel">
            {mfa ? (
              <form onSubmit={verifyMfa} noValidate className="login-card">
                <h2 className="login-card-title">Verificación</h2>
                <p className="login-card-sub">
                  {mfa.setupRequired
                    ? 'Configura tu app TOTP y confirma el acceso'
                    : 'Código de tu aplicación de autenticación'}
                </p>
                {mfa.setupRequired && (
                  <div className="login-mfa-box">
                    <p className="login-mfa-title">
                      Configura tu aplicación de autenticación (TOTP)
                    </p>
                    <p className="mt-1">
                      Añade esta cuenta en Google Authenticator, FreeOTP o similar e introduce el
                      código de 6 dígitos.
                    </p>
                    {mfa.secret && (
                      <p className="login-mfa-secret" aria-label="Secreto TOTP">
                        {mfa.secret}
                      </p>
                    )}
                    {mfa.otpauthUrl && (
                      <p className="login-mfa-uri">URI otpauth: {mfa.otpauthUrl}</p>
                    )}
                  </div>
                )}
                <label className="login-field">
                  <span className="login-label">Código de verificación</span>
                  <input
                    value={mfaCode}
                    onChange={(event) =>
                      setMfaCode(event.target.value.replace(/\D/g, '').slice(0, 6))
                    }
                    className="login-input"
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
                  <p className="login-alert login-alert-error" role="alert">
                    {error}
                  </p>
                )}
                <button type="submit" className="login-submit" disabled={loading}>
                  {loading ? (
                    <Loader2 size={16} className="animate-spin" />
                  ) : (
                    <LockKeyhole size={15} />
                  )}
                  Verificar y entrar
                </button>
                <p className="login-hint">
                  <button
                    type="button"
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
              <form onSubmit={submit} noValidate className="login-card">
                <h2 className="login-card-title">{setupMode ? 'Primer arranque' : 'Acceso'}</h2>
                <p className="login-card-sub">
                  {setupMode ? 'Crea la cuenta de administración' : 'Cuenta local o de directorio'}
                </p>

                <label className="login-field">
                  <span className="login-label">Usuario</span>
                  <input
                    value={username}
                    onChange={(event) => setUsername(event.target.value)}
                    className="login-input"
                    autoComplete="username"
                    autoFocus
                    required
                    minLength={3}
                    maxLength={32}
                    placeholder="tu.usuario"
                  />
                </label>

                {setupMode && (
                  <label className="login-field">
                    <span className="login-label">
                      Nombre visible
                      <small>opcional</small>
                    </span>
                    <input
                      value={displayName}
                      onChange={(event) => setDisplayName(event.target.value)}
                      className="login-input"
                      autoComplete="name"
                      maxLength={60}
                      placeholder="Tu nombre"
                    />
                  </label>
                )}

                <label className="login-field">
                  <span className="login-label">
                    Contraseña
                    {setupMode && <small>mínimo 8 caracteres</small>}
                  </span>
                  <input
                    type="password"
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    className="login-input"
                    autoComplete={setupMode ? 'new-password' : 'current-password'}
                    required
                    minLength={setupMode ? 8 : 1}
                  />
                </label>

                {setupMode && (
                  <label className="login-field">
                    <span className="login-label">Repetir contraseña</span>
                    <input
                      type="password"
                      value={confirm}
                      onChange={(event) => setConfirm(event.target.value)}
                      className="login-input"
                      autoComplete="new-password"
                      required
                    />
                  </label>
                )}

                {notice && !error && (
                  <p className="login-alert login-alert-info" role="status">
                    {notice}
                  </p>
                )}

                {error && (
                  <p className="login-alert login-alert-error" role="alert">
                    {error}
                  </p>
                )}

                <button type="submit" className="login-submit" disabled={loading}>
                  {loading ? (
                    <Loader2 size={16} className="animate-spin" />
                  ) : (
                    <LockKeyhole size={15} />
                  )}
                  {setupMode ? 'Crear administrador' : 'Entrar'}
                </button>

                <p className="login-hint">
                  {setupMode ? (
                    <button
                      type="button"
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
                {!setupMode && <p className="login-card-foot">Sesión cifrada · 8 h</p>}
              </form>
            )}
          </section>
        </div>
      </main>
    </div>
  );
}
