import { useEffect, useState } from 'react';
import { Ban, CheckCircle2, Cpu, KeyRound, LockOpen, Shield, ShieldOff, Trash2, UserCheck, UserPlus } from 'lucide-react';
import type { AuditEntry, ModelInfo, User } from '../lib/types.ts';
import { api, ApiError } from '../lib/api.ts';
import { useToast } from '../lib/toast.tsx';
import { formatDate } from '../lib/format.ts';
import { cn } from '../lib/utils.ts';
import Modal from './Modal.tsx';
import { Button, Field, Select } from './ui.tsx';

interface Props {
  open: boolean;
  currentUser: User;
  onClose: () => void;
}

export default function UsersDialog({ open, currentUser, onClose }: Props) {
  const [users, setUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(false);
  const [form, setForm] = useState({ username: '', displayName: '', password: '', role: 'user' as 'user' | 'admin' });
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState('');
  const [resetId, setResetId] = useState<string | null>(null);
  const [resetPassword, setResetPassword] = useState('');
  const [audit, setAudit] = useState<AuditEntry[]>([]);
  const [pendingDisable, setPendingDisable] = useState<User | null>(null);
  const [allModels, setAllModels] = useState<ModelInfo[]>([]);
  const [defaultModelValue, setDefaultModelValue] = useState('gemma4:e2b-it-qat');
  const [savingDefaultModel, setSavingDefaultModel] = useState(false);
  const { push } = useToast();

  const load = async () => {
    setLoading(true);
    try {
      const data = await api.listUsers();
      setUsers(data.users);
    } catch (err) {
      push(err instanceof ApiError ? err.message : 'No se pudo cargar la lista de usuarios', 'error');
    } finally {
      setLoading(false);
    }
    api
      .auditLog(150)
      .then((data) => setAudit(data.entries))
      .catch(() => undefined);
    // Modelos disponibles y el modelo fijado para usuarios comunes.
    api
      .models()
      .then((data) => {
        setAllModels(data.models);
        if (data.defaultModel) setDefaultModelValue(data.defaultModel);
      })
      .catch(() => undefined);
    if (currentUser.role === 'admin') {
      api
        .getDefaultModel()
        .then((data) => setDefaultModelValue(data.model))
        .catch(() => undefined);
    }
  };

  useEffect(() => {
    if (open) void load();
  }, [open]);

  const create = async () => {
    setError('');
    setCreating(true);
    try {
      await api.createUser({
        username: form.username.trim(),
        displayName: form.displayName.trim() || undefined,
        password: form.password,
        role: form.role,
      });
      setForm({ username: '', displayName: '', password: '', role: 'user' });
      push('Usuario creado', 'success');
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No se pudo crear el usuario');
    } finally {
      setCreating(false);
    }
  };

  const remove = async (user: User) => {
    if (!window.confirm(`¿Eliminar la cuenta de ${user.displayName}? Se borrarán sus conversaciones.`)) return;
    try {
      await api.deleteUser(user.id);
      push('Usuario eliminado', 'success');
      await load();
    } catch (err) {
      push(err instanceof ApiError ? err.message : 'No se pudo eliminar el usuario', 'error');
    }
  };

  const changeRole = async (user: User, role: 'admin' | 'user') => {
    try {
      await api.updateUserRole(user.id, role);
      push(
        role === 'admin'
          ? `${user.displayName} ahora es administrador`
          : `${user.displayName} ya no es administrador`,
        'success'
      );
      await load();
    } catch (err) {
      push(err instanceof ApiError ? err.message : 'No se pudo cambiar el rol', 'error');
    }
  };

  const saveReset = async (user: User) => {
    try {
      await api.resetPassword(user.id, resetPassword);
      push(`Contraseña de ${user.displayName} actualizada`, 'success');
      setResetId(null);
      setResetPassword('');
      await load();
    } catch (err) {
      push(err instanceof ApiError ? err.message : 'No se pudo cambiar la contraseña', 'error');
    }
  };

  const toggleDisabled = async (user: User) => {
    const next = !user.disabled;
    if (next) {
      setPendingDisable(user);
      return;
    }
    try {
      await api.setUserDisabled(user.id, false);
      push(`${user.displayName} quedó activado`, 'success');
      await load();
    } catch (err) {
      push(err instanceof ApiError ? err.message : 'No se pudo cambiar el estado de la cuenta', 'error');
    }
  };

  const confirmDisable = async () => {
    if (!pendingDisable) return;
    const user = pendingDisable;
    setPendingDisable(null);
    try {
      await api.setUserDisabled(user.id, true);
      push(`${user.displayName} quedó desactivado`, 'success');
      await load();
    } catch (err) {
      push(err instanceof ApiError ? err.message : 'No se pudo cambiar el estado de la cuenta', 'error');
    }
  };

  const saveDefaultModel = async () => {
    if (!defaultModelValue) return;
    setSavingDefaultModel(true);
    try {
      const data = await api.setDefaultModel(defaultModelValue);
      setDefaultModelValue(data.model);
      push(`Los usuarios comunes usarán ${data.model}`, 'success');
      await load();
    } catch (err) {
      push(err instanceof ApiError ? err.message : 'No se pudo cambiar el modelo de los usuarios', 'error');
    } finally {
      setSavingDefaultModel(false);
    }
  };

  const unlock = async (user: User) => {
    try {
      await api.unlockUser(user.id);
      push(`Cuenta de ${user.displayName} desbloqueada`, 'success');
      await load();
    } catch (err) {
      push(err instanceof ApiError ? err.message : 'No se pudo desbloquear la cuenta', 'error');
    }
  };

  const auditLabel = (event: string): string =>
    ({
      login_ok: 'Inicio de sesión correcto',
      login_fail: 'Inicio de sesión fallido',
      login_blocked: 'Intento con cuenta bloqueada',
      logout: 'Cierre de sesión',
      user_created: 'Cuenta creada',
      user_disabled: 'Cuenta desactivada',
      user_enabled: 'Cuenta activada',
      user_deleted: 'Cuenta eliminada',
      role_changed: 'Cambio de rol',
      password_reset: 'Contraseña restablecida',
      password_changed: 'Contraseña cambiada',
      share_created: 'Enlace público creado',
      share_revoked: 'Enlace público revocado',
      share_access: 'Acceso por enlace público',
      account_locked: 'Cuenta bloqueada por fallos',
      account_unlock: 'Cuenta desbloqueada',
      attachment_rejected: 'Archivo rechazado',
      default_model_changed: 'Modelo de usuarios comunes cambiado',
    })[event] ?? event;

  return (
    <>
    <Modal
      open={open}
      onClose={onClose}
      title="Usuarios"
      description="Solo los administradores pueden crear cuentas, asignar roles y restablecer contraseñas locales."
      size="lg"
      footer={
        <Button variant="secondary" onClick={onClose}>
          Cerrar
        </Button>
      }
    >
      <div className="space-y-6">
        <section>
          <h3 className="mb-2 flex items-center gap-2 text-[12.5px] font-semibold uppercase tracking-wide text-faint">
            <Cpu size={14} /> Modelo de los usuarios comunes
          </h3>
          <p className="mb-3 text-[12.5px] text-muted">
            Los usuarios sin rol de administrador no pueden elegir modelo. Usan siempre este: por defecto,{' '}
            <span className="font-medium text-ink-soft">gemma4:e2b-it-qat</span>. Los administradores sí eligen en
            cada conversación.
          </p>
          <div className="flex flex-col gap-2 rounded-md border border-line bg-surface-2/50 p-3 sm:flex-row sm:items-end">
            <div className="min-w-0 flex-1">
              <Field label="Modelo asignado">
                <Select
                  value={defaultModelValue}
                  onChange={(event) => setDefaultModelValue(event.target.value)}
                  disabled={allModels.length === 0 || savingDefaultModel}
                  aria-label="Modelo asignado a los usuarios comunes"
                >
                  {allModels.length === 0 && <option value={defaultModelValue}>{defaultModelValue}</option>}
                  {allModels.map((item) => (
                    <option key={item.name} value={item.name}>
                      {item.name}
                    </option>
                  ))}
                  {allModels.length > 0 && !allModels.some((item) => item.name === defaultModelValue) && (
                    <option value={defaultModelValue}>{defaultModelValue}</option>
                  )}
                </Select>
              </Field>
            </div>
            <Button variant="primary" onClick={saveDefaultModel} disabled={savingDefaultModel || !defaultModelValue}>
              {savingDefaultModel ? 'Guardando…' : 'Guardar modelo'}
            </Button>
          </div>
        </section>

        <section>
          <h3 className="mb-2 text-[12.5px] font-semibold uppercase tracking-wide text-faint">Cuentas</h3>
          {loading && users.length === 0 ? (
            <p className="text-[13px] text-muted">Cargando…</p>
          ) : (
            <ul className="divide-y divide-line overflow-hidden rounded-md border border-line">
              {users.map((user) => (
                <li key={user.id} className="bg-surface px-3 py-2.5">
                  <div className="flex flex-wrap items-start gap-3 sm:flex-nowrap sm:items-center">
                    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-surface-2 text-[11px] font-semibold text-ink-soft">
                      {user.displayName.slice(0, 2).toUpperCase()}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13.5px] font-medium">
                        <span className="truncate">{user.displayName}</span>
                        {user.source === 'ldap' && (
                          <span className="shrink-0 rounded-full bg-cyan/10 px-1.5 py-0.5 text-[10px] font-semibold tracking-wide text-cyan uppercase">
                            LDAP
                          </span>
                        )}
                        {user.disabled && (
                          <span className="shrink-0 rounded-full bg-danger/10 px-1.5 py-0.5 text-[10px] font-semibold tracking-wide text-danger uppercase">
                            Desactivada
                          </span>
                        )}
                        {user.lockedUntil && (
                          <span className="shrink-0 rounded-full bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-semibold tracking-wide text-amber-700 dark:text-amber-400 uppercase">
                            Bloqueada
                          </span>
                        )}
                        {user.id === currentUser.id && <span className="shrink-0 text-[11px] text-faint">(tú)</span>}
                      </p>
                      <p className="break-words text-[11.5px] text-faint">
                        @{user.username} · {user.role === 'admin' ? 'Administrador' : 'Usuario'} · desde{' '}
                        {formatDate(user.createdAt)}
                        {user.email ? ` · ${user.email}` : ''}
                      </p>
                      {(user.lastLockAt || user.lockedUntil) && (
                        <p className="mt-0.5 text-[11px] text-amber-700 dark:text-amber-400">
                          {user.lastLockAt ? `Último bloqueo: ${formatDate(user.lastLockAt)}` : null}
                          {user.lastLockAt && user.lockedUntil ? ' · ' : null}
                          {user.lockedUntil ? `Bloqueada hasta ${formatDate(user.lockedUntil)}` : null}
                        </p>
                      )}
                    </div>

                    <div className="flex w-full items-center gap-1 pl-11 sm:w-auto sm:pl-0">
                      {user.id !== currentUser.id && (
                        <>
                          <button
                            type="button"
                            onClick={() => toggleDisabled(user)}
                            className="rounded-sm p-1.5 text-muted transition hover:bg-surface-2 hover:text-ink"
                            title={user.disabled ? 'Activar cuenta' : 'Desactivar cuenta y cerrar sus sesiones'}
                            aria-label={`${user.disabled ? 'Activar' : 'Desactivar'} la cuenta de ${user.displayName}`}
                          >
                            {user.disabled ? <UserCheck size={15} /> : <Ban size={15} />}
                          </button>
                          <button
                            type="button"
                            onClick={() => unlock(user)}
                            className={cn(
                              'rounded-sm p-1.5 transition hover:bg-surface-2 hover:text-ink',
                              user.lockedUntil || user.lastLockAt ? 'text-amber-700 dark:text-amber-400' : 'text-muted'
                            )}
                            title="Quitar el bloqueo por intentos fallidos"
                            aria-label={`Desbloquear la cuenta de ${user.displayName}`}
                          >
                            <LockOpen size={15} />
                          </button>
                        </>
                      )}
                      {user.id !== currentUser.id && (
                        <button
                          type="button"
                          onClick={() => changeRole(user, user.role === 'admin' ? 'user' : 'admin')}
                          className="rounded-sm p-1.5 text-muted transition hover:bg-surface-2 hover:text-ink"
                          title={user.role === 'admin' ? 'Quitar rol de administrador' : 'Hacer administrador'}
                          aria-label={
                            user.role === 'admin'
                              ? `Quitar rol de administrador a ${user.displayName}`
                              : `Hacer administrador a ${user.displayName}`
                          }
                        >
                          {user.role === 'admin' ? <ShieldOff size={15} /> : <Shield size={15} />}
                        </button>
                      )}
                      {user.source !== 'ldap' && (
                        <button
                          type="button"
                          onClick={() => {
                            setResetId(resetId === user.id ? null : user.id);
                            setResetPassword('');
                          }}
                          className="rounded-sm p-1.5 text-muted transition hover:bg-surface-2 hover:text-ink"
                          title="Restablecer contraseña"
                          aria-label={`Restablecer contraseña de ${user.displayName}`}
                        >
                          <KeyRound size={15} />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => remove(user)}
                        disabled={user.id === currentUser.id}
                        className="rounded-sm p-1.5 text-muted transition hover:bg-danger/10 hover:text-danger disabled:opacity-30"
                        title="Eliminar cuenta"
                        aria-label={`Eliminar ${user.displayName}`}
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  </div>

                  {resetId === user.id && (
                    <div className="mt-2 flex flex-col gap-2 pl-11 sm:flex-row">
                      <input
                        type="password"
                        value={resetPassword}
                        onChange={(event) => setResetPassword(event.target.value)}
                        placeholder="Nueva contraseña (mín. 8)"
                        className="h-9 min-w-0 flex-1 rounded-sm border border-line bg-surface px-2.5 text-[12.5px] focus:border-cyan focus:ring-2 focus:ring-cyan/20 focus:outline-none"
                      />
                      <Button
                        size="sm"
                        variant="primary"
                        disabled={resetPassword.length < 8}
                        onClick={() => saveReset(user)}
                      >
                        Guardar
                      </Button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>

        <section>
          <h3 className="mb-2 flex items-center gap-2 text-[12.5px] font-semibold uppercase tracking-wide text-faint">
            <CheckCircle2 size={14} /> Registro de seguridad
          </h3>
          {audit.length === 0 ? (
            <p className="text-[13px] text-muted">Sin hechos registrados todavía.</p>
          ) : (
            <ul className="max-h-64 divide-y divide-line overflow-y-auto rounded-md border border-line">
              {audit.map((entry) => (
                <li key={entry.id} className="bg-surface px-3 py-2 text-[12.5px] break-words">
                  <span className="font-medium text-ink">{auditLabel(entry.event)}</span>
                  {entry.actorUsername ? <span className="text-muted"> · {entry.actorUsername}</span> : null}
                  {entry.targetUsername && entry.targetUsername !== entry.actorUsername ? (
                    <span className="text-faint"> → {entry.targetUsername}</span>
                  ) : null}
                  <span className="mt-0.5 block text-[11px] text-faint">
                    {formatDate(entry.createdAt)}
                    {entry.ip ? ` · ${entry.ip}` : ''}
                    {entry.detail ? ` · ${entry.detail}` : ''}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section>
          <h3 className="mb-2 flex items-center gap-2 text-[12.5px] font-semibold uppercase tracking-wide text-faint">
            <UserPlus size={14} /> Nueva cuenta
          </h3>
          <div className="grid gap-3 rounded-md border border-line bg-surface-2/50 p-3 sm:grid-cols-2">
            <Field label="Usuario">
              <input
                value={form.username}
                onChange={(event) => setForm({ ...form, username: event.target.value })}
                placeholder="ana"
                autoComplete="off"
                className="h-9 w-full rounded-sm border border-line bg-surface px-3 text-[13.5px] focus:border-cyan focus:ring-2 focus:ring-cyan/20 focus:outline-none"
              />
            </Field>
            <Field label="Nombre visible" hint="opcional">
              <input
                value={form.displayName}
                onChange={(event) => setForm({ ...form, displayName: event.target.value })}
                placeholder="Ana Pérez"
                autoComplete="off"
                className="h-9 w-full rounded-sm border border-line bg-surface px-3 text-[13.5px] focus:border-cyan focus:ring-2 focus:ring-cyan/20 focus:outline-none"
              />
            </Field>
            <Field label="Contraseña" hint="mínimo 8">
              <input
                type="password"
                value={form.password}
                onChange={(event) => setForm({ ...form, password: event.target.value })}
                autoComplete="new-password"
                className="h-9 w-full rounded-sm border border-line bg-surface px-3 text-[13.5px] focus:border-cyan focus:ring-2 focus:ring-cyan/20 focus:outline-none"
              />
            </Field>
            <Field label="Rol">
              <Select
                value={form.role}
                onChange={(event) => setForm({ ...form, role: event.target.value as 'user' | 'admin' })}
              >
                <option value="user">Usuario</option>
                <option value="admin">Administrador</option>
              </Select>
            </Field>
            {error && <p className="text-[12.5px] text-danger sm:col-span-2">{error}</p>}
            <div className="sm:col-span-2">
              <Button
                variant="primary"
                onClick={create}
                disabled={creating || form.username.trim().length < 3 || form.password.length < 8}
              >
                {creating ? 'Creando…' : 'Crear usuario'}
              </Button>
            </div>
          </div>
        </section>
      </div>
    </Modal>

    <Modal
      open={Boolean(pendingDisable)}
      onClose={() => setPendingDisable(null)}
      title="Desactivar cuenta"
      description="Esta acción cierra las sesiones activas de esa persona."
      size="sm"
      footer={
        <>
          <Button variant="ghost" onClick={() => setPendingDisable(null)}>
            Cancelar
          </Button>
          <Button
            variant="primary"
            className="bg-danger text-white hover:bg-danger/90"
            onClick={confirmDisable}
          >
            Desactivar cuenta
          </Button>
        </>
      }
    >
      <p className="text-[13.5px] text-ink-soft">
        Vas a desactivar la cuenta de{' '}
        <strong className="font-semibold">{pendingDisable?.displayName}</strong> (@{pendingDisable?.username}).
      </p>
      <p className="mt-2 text-[13px] text-muted">
        Esa persona no podrá entrar hasta que un administrador la active otra vez.
      </p>
    </Modal>
    </>
  );
}
