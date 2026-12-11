import { useState } from 'react';
import { api, ApiError } from '../lib/api.ts';
import { useToast } from '../lib/toast.tsx';
import Modal from './Modal.tsx';
import { Button, Field } from './ui.tsx';

export default function AccountDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const { push } = useToast();

  const reset = () => {
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
    setError('');
  };

  const submit = async () => {
    setError('');
    if (newPassword.length < 8) return setError('La nueva contraseña debe tener al menos 8 caracteres');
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

  return (
    <Modal
      open={open}
      onClose={() => {
        reset();
        onClose();
      }}
      title="Cambiar contraseña"
      description="Se cerrarán las demás sesiones abiertas con tu cuenta."
      size="sm"
      footer={
        <>
          <Button
            variant="ghost"
            onClick={() => {
              reset();
              onClose();
            }}
          >
            Cancelar
          </Button>
          <Button variant="primary" onClick={submit} disabled={saving || !currentPassword || !newPassword}>
            {saving ? 'Guardando…' : 'Cambiar contraseña'}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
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
      </div>
    </Modal>
  );
}
