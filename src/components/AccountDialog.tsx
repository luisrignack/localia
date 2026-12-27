import { useEffect, useState } from 'react';
import { Check, Copy, KeyRound, RefreshCw, Trash2 } from 'lucide-react';
import { api, ApiError } from '../lib/api.ts';
import type { ApiToken, ApiTokenScope } from '../lib/types.ts';
import { copyText } from '../lib/utils.ts';
import { useToast } from '../lib/toast.tsx';
import Modal from './Modal.tsx';
import { Button, Field } from './ui.tsx';

const EXPIRY_OPTIONS = [30, 90, 180, 365] as const;

const SCOPE_LABELS: Record<ApiTokenScope, string> = {
  chat: 'Chat',
  models: 'Modelos',
};

export default function AccountDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [tokens, setTokens] = useState<ApiToken[]>([]);
  const [tokenName, setTokenName] = useState('');
  const [tokenScopes, setTokenScopes] = useState<ApiTokenScope[]>(['chat', 'models']);
  const [tokenDays, setTokenDays] = useState<number>(90);
  const [creatingToken, setCreatingToken] = useState(false);
  const [freshToken, setFreshToken] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const { push } = useToast();

  const reset = () => {
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
    setError('');
  };

  useEffect(() => {
    if (!open) return;
    setFreshToken(null);
    setCopied(false);
    api
      .listApiTokens()
      .then((data) => setTokens(data.tokens))
      .catch(() => undefined);
  }, [open]);

  const submit = async () => {
    setError('');
    if (newPassword.length < 8)
      return setError('La nueva contraseña debe tener al menos 8 caracteres');
    if (newPassword !== confirmPassword) return setError('Las contraseñas no coinciden');

    setSaving(true);
    try {
      await api.changePassword(currentPassword, newPassword);
      push('Contraseña actualizada', 'success');
      reset();
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No se pudo cambiar la contraseña');
    } finally {
      setSaving(false);
    }
  };

  const toggleScope = (scope: ApiTokenScope) => {
    setTokenScopes((current) =>
      current.includes(scope) ? current.filter((item) => item !== scope) : [...current, scope],
    );
  };

  const createToken = async () => {
    if (!tokenName.trim() || tokenScopes.length === 0) return;
    setCreatingToken(true);
    try {
      const data = await api.createApiToken({
        name: tokenName.trim(),
        scopes: tokenScopes,
        expiresInDays: tokenDays,
      });
      setTokens((current) => [data.apiToken, ...current]);
      setFreshToken(data.token);
      setCopied(false);
      setTokenName('');
    } catch (err) {
      push(err instanceof ApiError ? err.message : 'No se pudo crear el token', 'error');
    } finally {
      setCreatingToken(false);
    }
  };

  const rotateToken = async (token: ApiToken) => {
    if (
      !window.confirm(
        `¿Rotar el token «${token.name}»? El token anterior dejará de funcionar de inmediato.`,
      )
    )
      return;
    try {
      const data = await api.rotateApiToken(token.id, tokenDays);
      setTokens((current) => current.map((item) => (item.id === token.id ? data.apiToken : item)));
      setFreshToken(data.token);
      setCopied(false);
      push('Token rotado', 'success');
    } catch (err) {
      push(err instanceof ApiError ? err.message : 'No se pudo rotar el token', 'error');
    }
  };

  const deleteToken = async (token: ApiToken) => {
    if (
      !window.confirm(
        `¿Revocar el token «${token.name}»? Las integraciones que lo usen dejarán de funcionar.`,
      )
    )
      return;
    try {
      await api.deleteApiToken(token.id);
      setTokens((current) => current.filter((item) => item.id !== token.id));
      push('Token revocado', 'success');
    } catch (err) {
      push(err instanceof ApiError ? err.message : 'No se pudo revocar el token', 'error');
    }
  };

  const copyFresh = async () => {
    if (!freshToken) return;
    const ok = await copyText(freshToken);
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    }
  };

  return (
    <Modal
      open={open}
      onClose={() => {
        reset();
        onClose();
      }}
      title="Cuenta"
      description="Cambia tu contraseña y gestiona tokens para la API compatible con OpenAI."
      size="md"
      footer={
        <Button
          variant="secondary"
          onClick={() => {
            reset();
            onClose();
          }}
        >
          Cerrar
        </Button>
      }
    >
      <div className="space-y-6">
        <section className="space-y-4">
          <h3 className="text-[12.5px] font-semibold uppercase tracking-wide text-faint">
            Contraseña
          </h3>
          <Field label="Contraseña actual">
            <input
              type="password"
              value={currentPassword}
              onChange={(event) => setCurrentPassword(event.target.value)}
              autoComplete="current-password"
              className="h-9 w-full rounded-sm border border-line bg-surface px-3 text-[13.5px] focus:border-cyan focus:ring-2 focus:ring-cyan/20 focus:outline-none"
            />
          </Field>
          <Field label="Nueva contraseña" hint="mínimo 8 caracteres">
            <input
              type="password"
              value={newPassword}
              onChange={(event) => setNewPassword(event.target.value)}
              autoComplete="new-password"
              className="h-9 w-full rounded-sm border border-line bg-surface px-3 text-[13.5px] focus:border-cyan focus:ring-2 focus:ring-cyan/20 focus:outline-none"
            />
          </Field>
          <Field label="Repetir nueva contraseña">
            <input
              type="password"
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
              autoComplete="new-password"
              className="h-9 w-full rounded-sm border border-line bg-surface px-3 text-[13.5px] focus:border-cyan focus:ring-2 focus:ring-cyan/20 focus:outline-none"
            />
          </Field>
          {error && <p className="text-[12.5px] text-danger">{error}</p>}
          <Button
            variant="primary"
            onClick={submit}
            disabled={saving || !currentPassword || !newPassword}
          >
            {saving ? 'Guardando…' : 'Cambiar contraseña'}
          </Button>
        </section>

        <section className="space-y-3 border-t border-line pt-5">
          <h3 className="flex items-center gap-1.5 text-[12.5px] font-semibold uppercase tracking-wide text-faint">
            <KeyRound size={13} /> Tokens de API compatible con OpenAI
          </h3>
          <p className="text-[12px] leading-snug text-muted">
            Usa estos tokens como <code>Authorization: Bearer …</code> en{' '}
            <code>/v1/chat/completions</code> y <code>/v1/models</code>. El token solo se muestra
            una vez al crearlo o rotarlo y caduca a los días indicados.
          </p>
          <div className="flex flex-wrap gap-2">
            <input
              value={tokenName}
              onChange={(event) => setTokenName(event.target.value)}
              placeholder="Nombre (p. ej. automatización)"
              aria-label="Nombre del token"
              maxLength={60}
              className="h-9 min-w-0 flex-1 rounded-sm border border-line bg-surface px-3 text-[13px] focus:border-cyan focus:ring-2 focus:ring-cyan/20 focus:outline-none"
            />
            <select
              value={tokenDays}
              onChange={(event) => setTokenDays(Number(event.target.value))}
              aria-label="Caducidad del token"
              className="h-9 rounded-sm border border-line bg-surface px-2 text-[12.5px] focus:border-cyan focus:ring-2 focus:ring-cyan/20 focus:outline-none"
            >
              {EXPIRY_OPTIONS.map((days) => (
                <option key={days} value={days}>
                  {days} días
                </option>
              ))}
            </select>
            <Button
              variant="primary"
              onClick={createToken}
              disabled={creatingToken || !tokenName.trim() || tokenScopes.length === 0}
            >
              {creatingToken ? 'Creando…' : 'Crear token'}
            </Button>
          </div>
          <div className="flex items-center gap-4 text-[12px] text-muted">
            <span>Alcances:</span>
            {(Object.keys(SCOPE_LABELS) as ApiTokenScope[]).map((scope) => (
              <label key={scope} className="inline-flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={tokenScopes.includes(scope)}
                  onChange={() => toggleScope(scope)}
                  className="accent-cyan"
                />
                {SCOPE_LABELS[scope]}
              </label>
            ))}
          </div>
          {freshToken && (
            <div className="rounded-md border border-cyan/40 bg-accent-soft/50 p-2.5">
              <p className="text-[11.5px] font-medium text-ink-soft">
                Copia este token ahora; no se volverá a mostrar.
              </p>
              <div className="mt-1.5 flex items-center gap-2">
                <code className="min-w-0 flex-1 truncate rounded border border-line bg-surface px-2 py-1 text-[11.5px]">
                  {freshToken}
                </code>
                <button
                  type="button"
                  onClick={copyFresh}
                  className="inline-flex shrink-0 items-center gap-1 rounded-sm border border-line bg-surface px-2 py-1 text-[12px] text-muted transition hover:text-ink"
                  aria-label="Copiar token"
                >
                  {copied ? <Check size={12} className="text-ok" /> : <Copy size={12} />}
                  {copied ? 'Copiado' : 'Copiar'}
                </button>
              </div>
            </div>
          )}
          {tokens.length === 0 ? (
            <p className="text-[12.5px] text-muted">No tienes tokens de API.</p>
          ) : (
            <ul className="divide-y divide-line overflow-hidden rounded-md border border-line">
              {tokens.map((token) => (
                <li key={token.id} className="flex items-center gap-2 px-3 py-2 text-[12.5px]">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{token.name}</p>
                    <p className="text-[11px] text-faint">
                      {token.scopes.map((scope) => SCOPE_LABELS[scope] ?? scope).join(' · ')}
                      {' · '}caduca {new Date(token.expiresAt).toLocaleDateString('es-ES')}
                    </p>
                    <p className="text-[11px] text-faint">
                      Creado {new Date(token.createdAt).toLocaleDateString('es-ES')}
                      {token.lastUsedAt
                        ? ` · último uso ${new Date(token.lastUsedAt).toLocaleDateString('es-ES')}${token.lastUsedIp ? ` (${token.lastUsedIp})` : ''}`
                        : ' · sin usar'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => rotateToken(token)}
                    className="rounded-sm p-1.5 text-muted transition hover:bg-surface-2 hover:text-ink"
                    title="Rotar token"
                    aria-label={`Rotar token ${token.name}`}
                  >
                    <RefreshCw size={14} />
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteToken(token)}
                    className="rounded-sm p-1.5 text-muted transition hover:bg-surface-2 hover:text-danger"
                    title="Revocar token"
                    aria-label={`Revocar token ${token.name}`}
                  >
                    <Trash2 size={14} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </Modal>
  );
}
