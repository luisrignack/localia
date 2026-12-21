/**
 * Validación estructural mínima de paquetes Open XML (DOCX/XLSX) antes de
 * entregarlos a mammoth/ExcelJS. No descomprime nada: lee el directorio
 * central del ZIP y comprueba entradas, rutas y tamaños declarados.
 */

/** Tope de entradas del paquete. Un documento normal tiene decenas. */
const MAX_ENTRIES = 4096;

/** Tope de tamaño descomprimido declarado (los archivos subidos son ≤ 15 MB). */
const MAX_UNCOMPRESSED_BYTES = 128 * 1024 * 1024;

const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_SIGNATURE = 0x02014b50;

function findEocd(buffer: Buffer): number {
  const min = Math.max(0, buffer.length - 22 - 0xffff);
  for (let i = buffer.length - 22; i >= min; i -= 1) {
    if (buffer.readUInt32LE(i) === EOCD_SIGNATURE) return i;
  }
  return -1;
}

export function isValidOoxmlZip(buffer: Buffer, kind: 'docx' | 'xlsx'): boolean {
  if (buffer.length < 22) return false;
  const eocd = findEocd(buffer);
  if (eocd < 0) return false;

  const totalEntries = buffer.readUInt16LE(eocd + 10);
  const centralSize = buffer.readUInt32LE(eocd + 12);
  const centralOffset = buffer.readUInt32LE(eocd + 16);

  if (totalEntries === 0 || totalEntries > MAX_ENTRIES) return false;
  if (centralOffset + centralSize > buffer.length) return false;

  let offset = centralOffset;
  let uncompressedTotal = 0;
  let hasContentTypes = false;
  let hasMainPart = false;

  for (let i = 0; i < totalEntries; i += 1) {
    if (offset + 46 > buffer.length || buffer.readUInt32LE(offset) !== CENTRAL_SIGNATURE) {
      return false;
    }

    const flags = buffer.readUInt16LE(offset + 8);
    const compressedSize = buffer.readUInt32LE(offset + 20);
    const uncompressedSize = buffer.readUInt32LE(offset + 24);
    const nameLength = buffer.readUInt16LE(offset + 28);
    const extraLength = buffer.readUInt16LE(offset + 30);
    const commentLength = buffer.readUInt16LE(offset + 32);
    const next = offset + 46 + nameLength + extraLength + commentLength;
    if (next > buffer.length) return false;

    // Paquetes OOXML no deben venir cifrados a nivel ZIP.
    if (flags & 0x0001) return false;
    if (uncompressedSize === 0xffffffff || compressedSize === 0xffffffff) return false;

    const name = buffer.subarray(offset + 46, offset + 46 + nameLength).toString('utf8');
    if (
      !name ||
      name.startsWith('/') ||
      name.includes('\\') ||
      name.split('/').some((part) => part === '..')
    ) {
      return false;
    }

    uncompressedTotal += uncompressedSize;
    if (uncompressedTotal > MAX_UNCOMPRESSED_BYTES) return false;

    if (name === '[Content_Types].xml') hasContentTypes = true;
    const mainPart = kind === 'docx' ? 'word/document.xml' : 'xl/workbook.xml';
    if (name === mainPart) hasMainPart = true;

    offset = next;
  }

  return hasContentTypes && hasMainPart;
}
