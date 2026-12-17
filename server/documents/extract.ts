import { extname } from 'node:path';
import mammoth from 'mammoth';
import { PDFParse } from 'pdf-parse';
import ExcelJS from 'exceljs';

/** Tamaño máximo de un archivo subido por el usuario. */
export const MAX_ATTACHMENT_BYTES = 15 * 1024 * 1024;

/** Texto máximo que se guarda y se envía al modelo por archivo. */
export const MAX_ATTACHMENT_CHARS = 200_000;

/** Filas y columnas que se leen como máximo de cada hoja de cálculo. */
const MAX_SHEET_ROWS = 1_000;
const MAX_SHEET_COLUMNS = 40;

export type AttachmentKind = 'txt' | 'docx' | 'xlsx' | 'pdf' | 'png' | 'jpg' | 'webp' | 'gif';

export const ATTACHMENT_KINDS: AttachmentKind[] = [
  'txt',
  'docx',
  'xlsx',
  'pdf',
  'png',
  'jpg',
  'webp',
  'gif',
];

export const IMAGE_KINDS = new Set<AttachmentKind>(['png', 'jpg', 'webp', 'gif']);

export function isImageKind(kind: AttachmentKind): boolean {
  return IMAGE_KINDS.has(kind);
}

/** Tamaño máximo de una imagen (antes de convertirla a base64). */
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

/** Extensiones de texto plano admitidas. */
const TEXT_EXTENSIONS = new Set([
  '.txt',
  '.md',
  '.csv',
  '.tsv',
  '.json',
  '.log',
  '.xml',
  '.html',
  '.htm',
  '.yaml',
  '.yml',
  '.ini',
]);

export const ATTACHMENT_ACCEPT =
  '.txt,.md,.csv,.tsv,.json,.log,.docx,.xlsx,.pdf,.png,.jpg,.jpeg,.jfif,.webp,.gif';

export function attachmentKindFor(filename: string): AttachmentKind | null {
  const ext = extname(filename).toLowerCase();
  if (ext === '.docx') return 'docx';
  if (ext === '.xlsx') return 'xlsx';
  if (ext === '.pdf') return 'pdf';
  if (ext === '.png') return 'png';
  if (ext === '.jpg' || ext === '.jpeg' || ext === '.jfif') return 'jpg';
  if (ext === '.webp') return 'webp';
  if (ext === '.gif') return 'gif';
  if (TEXT_EXTENSIONS.has(ext)) return 'txt';
  return null;
}

/** Firma real de una imagen, según sus primeros bytes. */
function sniffImageKind(buffer: Buffer): 'png' | 'jpg' | 'webp' | 'gif' | null {
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'png';
  }
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'jpg';
  }
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('latin1') === 'RIFF' &&
    buffer.subarray(8, 12).toString('latin1') === 'WEBP'
  ) {
    return 'webp';
  }
  if (
    buffer.length >= 6 &&
    (buffer.subarray(0, 6).toString('latin1') === 'GIF87a' ||
      buffer.subarray(0, 6).toString('latin1') === 'GIF89a')
  ) {
    return 'gif';
  }
  return null;
}

/**
 * Tipo real según el contenido (firma), no según el nombre. El nombre lo
 * pone el usuario y puede mentir (por ejemplo, `foto.pdf` con bytes de un
 * ejecutable). Se acepta solo si la firma coincide con la extensión.
 * - PDF: empieza por `%PDF-`
 * - DOCX/XLSX: son paquetes ZIP (`PK\x03\x04`); se distingue por la entrada
 *   `[Content_Types].xml` que todo paquete Open XML trae.
 * - Texto: sin bytes de control raros y decodificable como texto.
 */
export function sniffAttachmentKind(filename: string, buffer: Buffer): AttachmentKind | null {
  const expected = attachmentKindFor(filename);
  if (!expected || buffer.length === 0) return null;

  if (isImageKind(expected)) {
    const detected = sniffImageKind(buffer);
    return detected === expected ? expected : null;
  }

  if (expected === 'pdf') {
    return buffer.subarray(0, 5).toString('latin1') === '%PDF-' ? 'pdf' : null;
  }

  const isZip =
    buffer.length >= 4 &&
    buffer[0] === 0x50 &&
    buffer[1] === 0x4b &&
    buffer[2] === 0x03 &&
    buffer[3] === 0x04;
  if (expected === 'docx' || expected === 'xlsx') {
    if (!isZip) return null;
    // El paquete debe contener [Content_Types].xml; si no, no es OOXML.
    const head = buffer.subarray(0, Math.min(buffer.length, 124 * 1024)).toString('latin1');
    if (!head.includes('[Content_Types].xml')) return null;
    return expected;
  }

  // Texto plano: rechaza binarios con muchos bytes NUL o de control.
  if (isZip || (buffer.length >= 4 && buffer.subarray(0, 4).toString('latin1') === '%PDF'))
    return null;
  const sample = buffer.subarray(0, Math.min(buffer.length, 4096));
  let suspicious = 0;
  for (const byte of sample) {
    if (byte === 0) return null;
    if (byte < 0x09 || (byte > 0x0d && byte < 0x20) || byte === 0x7f) suspicious += 1;
  }
  if (suspicious > sample.length * 0.05) return null;
  try {
    decodeText(buffer);
  } catch {
    return null;
  }
  return 'txt';
}

export function attachmentLabel(kind: AttachmentKind): string {
  if (kind === 'docx') return 'Word';
  if (kind === 'xlsx') return 'Excel';
  if (kind === 'pdf') return 'PDF';
  if (isImageKind(kind)) return 'Imagen';
  return 'Texto';
}

/** Busca el BOM de UTF-16 y decodifica con esa codificación. */
function decodeText(buffer: Buffer): string {
  if (buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xfe) {
    return new TextDecoder('utf-16le').decode(buffer.subarray(2));
  }
  if (buffer.length >= 2 && buffer[0] === 0xfe && buffer[1] === 0xff) {
    return new TextDecoder('utf-16be').decode(buffer.subarray(2));
  }

  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  } catch {
    // Archivos antiguos en Windows-1252 (frecuentes en documentos de oficina).
    return new TextDecoder('windows-1252').decode(buffer);
  }
}

async function extractDocx(buffer: Buffer): Promise<string> {
  const result = await mammoth.extractRawText({ buffer });
  return result.value;
}

/** Texto visible de una celda de ExcelJS (valor simple, fórmula, enlace o texto enriquecido). */
function xlsxCellText(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'object') {
    const cell = value as Record<string, unknown>;
    if (Array.isArray(cell.richText)) {
      return cell.richText
        .map((part) =>
          part && typeof part === 'object' ? String((part as { text?: unknown }).text ?? '') : '',
        )
        .join('');
    }
    if ('result' in cell) return xlsxCellText(cell.result);
    if ('text' in cell) return String(cell.text ?? '');
    if ('error' in cell) return '';
    if ('formula' in cell) return '';
    return '';
  }
  return String(value);
}

async function extractXlsx(buffer: Buffer): Promise<string> {
  const workbook = new ExcelJS.Workbook();
  // El tipo Buffer de ExcelJS y el de @types/node no coinciden en la firma
  // genérica de Node 24; en tiempo de ejecución es el mismo Uint8Array.
  await workbook.xlsx.load(buffer as unknown as Parameters<typeof workbook.xlsx.load>[0]);
  const parts: string[] = [];
  const multiple = workbook.worksheets.length > 1;

  workbook.eachSheet((worksheet) => {
    // ExcelJS ya tiene el libro en memoria; se recorren solo las filas y
    // columnas permitidas para no amplificar el coste en hojas gigantes.
    const rows = Math.min(worksheet.rowCount, MAX_SHEET_ROWS);
    const columns = Math.min(worksheet.columnCount, MAX_SHEET_COLUMNS);
    if (rows <= 0 || columns <= 0) return;

    const lines: string[] = [];
    for (let r = 1; r <= rows; r += 1) {
      const row = worksheet.getRow(r);
      const cells: string[] = [];
      let hasValue = false;
      for (let c = 1; c <= columns; c += 1) {
        const text = xlsxCellText(row.getCell(c).value).replace(/\s+/g, ' ').trim();
        if (text) hasValue = true;
        cells.push(text);
      }
      if (hasValue) lines.push(cells.join(' | '));
    }

    if (!lines.length) return;
    parts.push(`## Hoja: ${worksheet.name}`, ...lines);
    if (multiple) parts.push('');
  });

  return parts.join('\n');
}

async function extractPdf(buffer: Buffer): Promise<string> {
  const parser = new PDFParse({ data: new Uint8Array(buffer) });
  try {
    const result = await parser.getText();
    // `text` incluye marcadores de página ("-- 1 of 1 --"); las páginas no.
    return result.pages
      .map((page) => page.text.trim())
      .filter(Boolean)
      .join('\n\n');
  } finally {
    await parser.destroy().catch(() => undefined);
  }
}

export interface ExtractedAttachment {
  kind: AttachmentKind;
  text: string;
  chars: number;
  truncated: boolean;
}

/** Quita líneas en blanco repetidas y espacios sobrantes al final de cada línea. */
function tidy(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+$/gm, '')
    .replace(/\n{4,}/g, '\n\n\n')
    .trim();
}

/**
 * Extrae el texto de un archivo subido. Lanza un Error con un mensaje legible
 * cuando el formato no se admite o el archivo no se puede leer.
 */
export async function extractAttachmentText(
  filename: string,
  buffer: Buffer,
): Promise<ExtractedAttachment> {
  const kind = sniffAttachmentKind(filename, buffer);
  if (!kind || !attachmentKindFor(filename)) {
    throw new Error(
      'El contenido del archivo no coincide con su extensión. Puede ser un archivo dañado o de otro tipo.',
    );
  }

  if (buffer.length === 0) throw new Error('El archivo está vacío');

  let raw: string;
  try {
    if (kind === 'docx') raw = await extractDocx(buffer);
    else if (kind === 'xlsx') raw = await extractXlsx(buffer);
    else if (kind === 'pdf') raw = await extractPdf(buffer);
    else raw = decodeText(buffer);
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    throw new Error(`No se pudo leer el archivo: ${detail.slice(0, 160)}`, { cause: err });
  }

  let text = tidy(raw);
  if (!text) {
    if (kind === 'pdf') {
      throw new Error('El PDF no tiene texto seleccionable. Parece un escaneo o una imagen.');
    }
    if (kind === 'xlsx') throw new Error('La hoja de cálculo no tiene datos legibles');
    throw new Error('El archivo no tiene texto');
  }

  const truncated = text.length > MAX_ATTACHMENT_CHARS;
  if (truncated) text = text.slice(0, MAX_ATTACHMENT_CHARS);

  return { kind, text, chars: text.length, truncated };
}
