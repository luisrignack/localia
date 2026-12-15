import { useEffect, useState } from 'react';
import { KeyRound, Shield, ShieldOff, Trash2, UserPlus } from 'lucide-react';
import type { User } from '../lib/types.ts';
import { api, ApiError } from '../lib/api.ts';
import { useToast } from '../lib/toast.tsx';
import { formatDate } from '../lib/format.ts';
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

  return (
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
          <h3 className="mb-2 text-[12.5px] font-semibold uppercase tracking-wide text-faint">Cuentas</h3>
          {loading && users.length === 0 ? (
            <p className="text-[13px] text-muted">Cargando…</p>
          ) : (
            <ul className="divide-y divide-line overflow-hidden rounded-md border border-line">
              {users.map((user) => (
                <li key={user.id} className="bg-surface px-3 py-2.5">
                  <div className="flex items-center gap-3">
                    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-surface-2 text-[11px] font-semibold text-ink-soft">
                      {user.displayName.slice(0, 2).toUpperCase()}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="flex items-center gap-2 truncate text-[13.5px] font-medium">
                        <span className="truncate">{user.displayName}</span>
                        {user.source === 'ldap' && (
                          <span className="shrink-0 rounded-full bg-cyan/10 px-1.5 py-0.5 text-[10px] font-semibold tracking-wide text-cyan uppercase">
                            LDAP
                          </span>
                        )}
                        {user.id === currentUser.id && <span className="shrink-0 text-[11px] text-faint">(tú)</span>}
                      </p>
                      <p className="truncate text-[11.5px] text-faint">
                        @{user.username} · {user.role === 'admin' ? 'Administrador' : 'Usuario'} · desde{' '}
                        {formatDate(user.createdAt)}
                        {user.email ? ` · ${user.email}` : ''}
                      </p>
                    </div>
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

                  {resetId === user.id && (
                    <div className="mt-2 flex gap-2 pl-11">
                      <input
                        type="password"
                        value={resetPassword}
                        onChange={(event) => setResetPassword(event.target.value)}
                        placeholder="Nueva contraseña (mín. 8)"
                        className="h-8 flex-1 rounded-sm border border-line bg-surface px-2.5 text-[12.5px] focus:border-cyan focus:ring-2 focus:ring-cyan/20 focus:outline-none"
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
  );
}
