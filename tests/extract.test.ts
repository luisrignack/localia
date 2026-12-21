import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';

// Límites bajos para que la prueba de contención sea rápida y determinista.
process.env.EXTRACT_MAX_MEMORY_MB = '64';
process.env.EXTRACT_TIMEOUT_MS = '15000';
process.env.LOG_LEVEL = 'silent';

const { extractAttachmentText, MAX_ATTACHMENT_CHARS } =
  await import('../server/documents/extract.ts');
const { extractAttachmentInWorker } = await import('../server/documents/worker.ts');

after(() => {
  // Nada que limpiar: no se toca DATA_DIR.
});

test('extrae el texto de un .xlsx real con ExcelJS', async () => {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Datos');
  sheet.addRow(['Nombre', 'Edad']);
  sheet.addRow(['Ana', 34]);
  sheet.getCell('C1').value = { formula: 'B2*2', result: 68 };
  sheet.getCell('D2').value = new Date('2026-01-02T00:00:00.000Z');

  const buffer = Buffer.from(await workbook.xlsx.writeBuffer());
  const result = await extractAttachmentText('datos.xlsx', buffer);

  assert.equal(result.kind, 'xlsx');
  assert.match(result.text, /## Hoja: Datos/);
  assert.match(result.text, /Nombre \| Edad/);
  assert.match(result.text, /Ana \| 34/);
  assert.match(result.text, /68/);
  assert.match(result.text, /2026-01-02/);
  assert.equal(result.truncated, false);
});

/** DOCX mínimo con un documento XML muy comprimible (zip bomb). */
async function compressedDocx(xmlBytes: number): Promise<Buffer> {
  const zip = new JSZip();
  zip.file(
    '[Content_Types].xml',
    '<?xml version="1.0" encoding="UTF-8"?>' +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/word/document.xml" ' +
      'ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
      '</Types>',
  );
  zip.file(
    '_rels/.rels',
    '<?xml version="1.0" encoding="UTF-8"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" ' +
      'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" ' +
      'Target="word/document.xml"/>' +
      '</Relationships>',
  );
  zip.file(
    'word/document.xml',
    '<?xml version="1.0" encoding="UTF-8"?>' +
      '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
      '<w:body><w:p><w:r><w:t>' +
      'A'.repeat(xmlBytes) +
      '</w:t></w:r></w:p></w:body></w:document>',
  );

  return zip.generateAsync({
    type: 'nodebuffer',
    compression: 'DEFLATE',
    compressionOptions: { level: 9 },
  });
}

test(
  'un DOCX con compresión extrema no agota el proceso ni devuelve texto sin límite',
  { timeout: 40_000 },
  async () => {
    const bomb = await compressedDocx(20 * 1024 * 1024);
    assert.ok(bomb.length < 1024 * 1024, 'el archivo comprimido debe ser pequeño');

    const started = Date.now();
    try {
      const result = await extractAttachmentInWorker('bomba.docx', bomb);
      assert.ok(
        result.text.length <= MAX_ATTACHMENT_CHARS,
        'el texto extraído debe quedar truncado al máximo permitido',
      );
    } catch (err) {
      assert.match(
        String(err),
        /memoria|dañado|malicioso|tardó|no se pudo leer/i,
        'el error debe ser legible para el usuario',
      );
    }
    assert.ok(Date.now() - started < 30_000, 'la extracción debe terminar dentro del plazo');
  },
);

test('un DOCX corrupto se rechaza con un mensaje legible', async () => {
  const corrupt = Buffer.concat([Buffer.from('PK\x03\x04', 'latin1'), Buffer.alloc(256, 0x78)]);
  await assert.rejects(
    () => extractAttachmentText('roto.docx', corrupt),
    /no coincide|no se pudo leer/i,
  );
});

test('un DOCX sin la parte principal o con rutas traversal se rechaza', async () => {
  const missingMain = new JSZip();
  missingMain.file('[Content_Types].xml', '<Types/>');
  missingMain.file('word/styles.xml', '<styles/>');
  const bufferWithoutMain = await missingMain.generateAsync({ type: 'nodebuffer' });
  await assert.rejects(
    () => extractAttachmentText('falso.docx', bufferWithoutMain),
    /no coincide/i,
  );

  const withTraversal = new JSZip();
  withTraversal.file('[Content_Types].xml', '<Types/>');
  withTraversal.file('word/document.xml', '<document/>');
  withTraversal.file('../evil.txt', 'fuera');
  const bufferTraversal = await withTraversal.generateAsync({ type: 'nodebuffer' });
  await assert.rejects(
    () => extractAttachmentText('traversal.docx', bufferTraversal),
    /no coincide/i,
  );
});
