import { parentPort, workerData } from 'node:worker_threads';
import { extractAttachmentText } from './extract.ts';

interface WorkerInput {
  filename: string;
  buffer: Uint8Array;
}

const { filename, buffer } = workerData as WorkerInput;

try {
  const data = Buffer.from(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  const result = await extractAttachmentText(filename, data);
  parentPort?.postMessage({ ok: true, result });
} catch (err) {
  parentPort?.postMessage({
    ok: false,
    error: err instanceof Error ? err.message : String(err),
  });
} finally {
  parentPort?.close();
}
