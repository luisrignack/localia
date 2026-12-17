import { Worker } from 'node:worker_threads';
import { config } from '../config.ts';
import type { ExtractedAttachment } from './extract.ts';

interface WorkerReply {
  ok: boolean;
  result?: ExtractedAttachment;
  error?: string;
}

/**
 * Extrae el texto de un adjunto en un worker aparte con límites de memoria y
 * tiempo. Un DOCX/XLSX/PDF malicioso (zip bomb, ReDoS, PDF bomba) solo puede
 * agotar los recursos del worker; pasado el tiempo máximo se termina.
 */
export function extractAttachmentInWorker(
  filename: string,
  buffer: Buffer,
): Promise<ExtractedAttachment> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./extract-worker.ts', import.meta.url), {
      workerData: { filename, buffer },
      resourceLimits: {
        maxOldGenerationSizeMb: config.extractMaxMemoryMb,
        maxYoungGenerationSizeMb: 32,
        stackSizeMb: 4,
      },
      stdout: true,
      stderr: true,
    });

    let settled = false;

    const finish = (action: () => void): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      void worker.terminate().catch(() => undefined);
      action();
    };

    const timer = setTimeout(() => {
      finish(() =>
        reject(
          new Error(
            'La extracción del archivo tardó demasiado. Puede ser un archivo dañado o malicioso.',
          ),
        ),
      );
    }, config.extractTimeoutMs);

    worker.once('message', (reply: WorkerReply) => {
      finish(() => {
        if (reply.ok && reply.result) resolve(reply.result);
        else reject(new Error(reply.error ?? 'No se pudo leer el archivo'));
      });
    });

    worker.once('error', (err: Error) => {
      finish(() =>
        reject(
          new Error(
            /memory|allocation|out of memory/i.test(err.message)
              ? 'El archivo consume demasiada memoria. Puede ser un archivo dañado o malicioso.'
              : `No se pudo leer el archivo: ${err.message}`,
          ),
        ),
      );
    });

    worker.once('exit', (code) => {
      if (code !== 0) {
        finish(() =>
          reject(
            new Error(
              'La extracción del archivo terminó de forma inesperada. Puede ser un archivo dañado o malicioso.',
            ),
          ),
        );
      }
    });
  });
}
