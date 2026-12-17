import { useState } from 'react';
import { api, ApiError } from '../lib/api.ts';
import type { AttachmentMeta } from '../lib/types.ts';

type Push = (message: string, kind?: 'error' | 'success' | 'info') => void;

/** Borrador de adjuntos del mensaje que se está escribiendo. */
export function useAttachmentDraft(push: Push) {
  const [attachments, setAttachments] = useState<AttachmentMeta[]>([]);
  const [uploading, setUploading] = useState(0);

  const addFiles = async (files: File[]) => {
    let total = attachments.length;
    for (const file of files) {
      if (total >= 5) {
        push('Máximo 5 archivos por mensaje', 'error');
        break;
      }
      const isImage =
        file.type.startsWith('image/') || /\.(png|jpe?g|jfif|webp|gif)$/i.test(file.name);
      if (file.size > (isImage ? 10 * 1024 * 1024 : 15 * 1024 * 1024)) {
        push(`${file.name} supera ${isImage ? 'los 10 MB' : 'los 15 MB'}`, 'error');
        continue;
      }
      setUploading((count) => count + 1);
      try {
        const attachment = await api.uploadFile(file);
        total += 1;
        setAttachments((current) => [...current, attachment]);
        if (attachment.truncated) {
          push(`${file.name}: es muy largo, se leerá solo el comienzo`, 'error');
        }
      } catch (err) {
        push(
          err instanceof ApiError
            ? `${file.name}: ${err.message}`
            : `${file.name}: no se pudo subir`,
          'error',
        );
      } finally {
        setUploading((count) => count - 1);
      }
    }
  };

  const removeAttachment = (attachmentId: string) => {
    setAttachments((current) => current.filter((attachment) => attachment.id !== attachmentId));
    void api.deleteAttachment(attachmentId).catch(() => undefined);
  };

  return { attachments, setAttachments, uploading, addFiles, removeAttachment };
}
