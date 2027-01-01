import { mkdtempSync, rmSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import assert from 'node:assert/strict';

// Aísla la base de datos y evita llamadas reales a Ollama.
const dataDir = mkdtempSync(join(tmpdir(), 'localia-unit-'));
process.env.DATA_DIR = dataDir;
process.env.OLLAMA_URL = 'http://127.0.0.1:9';
process.env.LOG_LEVEL = 'silent';

const { hashPassword, hashPasswordAsync, verifyPassword, verifyPasswordAsync } =
  await import('../server/auth.ts');
const { ldapUserFilter } = await import('../server/ldap.ts');
const { redactUrl, requestSerializer } = await import('../server/logging.ts');
const { fitToContext } = await import('../server/routes/conversations.ts');
const { isAllowedModel, thinkingOption } = await import('../server/ollama.ts');
const { db } = await import('../server/db.ts');
const store = await import('../server/store.ts');
const { detectDocumentKind, safeFilename } = await import('../server/documents/kind.ts');
const { parseMarkdown, extractTitle } = await import('../server/documents/parse.ts');
const { buildDocx } = await import('../server/documents/docx.ts');
const { buildPptx } = await import('../server/documents/pptx.ts');
const { buildShareMailto } = await import('../src/lib/share.ts');
const { greetingFor, pickWelcomeQuestion, readRecentQuestions, rememberQuestion } =
  await import('../src/lib/greeting.ts');
const { PROMPT_CARDS, PROMPT_CATEGORIES, PROMPT_BATCH_SIZE, promptBatchAt, nextPromptBatch } =
  await import('../src/lib/prompts.ts');

after(() => {
  db.close();
  rmSync(dataDir, { recursive: true, force: true });
});

test('MODEL_PATTERN por defecto permite Gemma 4, Minico M2, Qwen2.5 Coder y Nemotron Dory2', () => {
  assert.equal(isAllowedModel('gemma4:e2b-it-qat'), true);
  assert.equal(isAllowedModel('minico-m2:1.7b-q8_0'), true);
  assert.equal(isAllowedModel('qwen2.5-coder:3b-instruct-q5_0'), true);
  assert.equal(isAllowedModel('nemotron-dory2:4b-abliterated-q4_k_m'), true);
  assert.equal(isAllowedModel('otro-modelo:latest'), false);
});

test('el esfuerzo de razonamiento es bajo para Minico M2 y configurable', () => {
  const minico = { family: 'lfm3', capabilities: ['thinking', 'completion'] };
  const gemma = { family: 'gemma4', capabilities: ['thinking', 'completion'] };
  const plain = { family: 'gemma4', capabilities: ['completion'] };

  assert.equal(thinkingOption(minico, 'auto'), 'low');
  assert.equal(thinkingOption(gemma, 'auto'), true);
  assert.equal(thinkingOption(plain, 'auto'), undefined);
  assert.equal(thinkingOption(minico, 'high'), 'high');
  assert.equal(thinkingOption(minico, 'off'), false);
});

test('las contraseñas se guardan con scrypt y se verifican', () => {
  const hash = hashPassword('correcta-horse-battery');
  assert.match(hash, /^scrypt\$\d+\$\d+\$\d+\$[0-9a-f]+\$[0-9a-f]+$/);
  assert.equal(verifyPassword('correcta-horse-battery', hash), true);
  assert.equal(verifyPassword('otra-cosa', hash), false);
});

test('dos hashes de la misma contraseña usan sales distintas', () => {
  const a = hashPassword('misma-contraseña');
  const b = hashPassword('misma-contraseña');
  assert.notEqual(a, b);
  assert.equal(verifyPassword('misma-contraseña', a), true);
  assert.equal(verifyPassword('misma-contraseña', b), true);
});

test('un hash corrupto no autentica', () => {
  assert.equal(verifyPassword('x', ''), false);
  assert.equal(verifyPassword('x', 'scrypt$1$2$3$zz$zz'), false);
  assert.equal(verifyPassword('x', 'bcrypt$1$2$3$aa$bb'), false);
});

test('la derivación asíncrona es compatible con la síncrona', async () => {
  const hash = await hashPasswordAsync('clave-asincrona');
  assert.equal(await verifyPasswordAsync('clave-asincrona', hash), true);
  assert.equal(await verifyPasswordAsync('otra-cosa', hash), false);
  assert.equal(await verifyPasswordAsync('x', ''), false);

  // Los hashes ya guardados (síncronos) siguen siendo válidos.
  assert.equal(verifyPassword('clave-asincrona', hash), true);
  assert.equal(await verifyPasswordAsync('clave-sincrona', hashPassword('clave-sincrona')), true);
});

test('el filtro LDAP neutraliza los caracteres especiales', () => {
  assert.equal(ldapUserFilter('ana'), '(&(objectClass=person)(uid=ana))');

  const attack = ldapUserFilter('*)(uid=*');
  assert.ok(!attack.includes('*'), attack);
  assert.match(attack, /\(uid=\\2a\\29\\28uid=\\2a\)/);
});

test('los logs no conservan el token de los enlaces públicos', () => {
  assert.equal(redactUrl('/api/shared/abc123'), '/api/shared/[redacted]');
  assert.equal(
    redactUrl('/api/shared/abc123/attachments/def456/content'),
    '/api/shared/[redacted]/attachments/def456/content',
  );
  assert.equal(redactUrl('/api/shared/abc123?x=1'), '/api/shared/[redacted]?x=1');
  assert.equal(redactUrl('/api/conversations/abc'), '/api/conversations/abc');
  assert.equal(redactUrl('/api/status?token=secreto'), '/api/status?token=[redacted]');

  const serialized = requestSerializer({
    method: 'GET',
    url: '/api/shared/token-real',
    hostname: 'localia.lan',
    ip: '10.0.0.5',
    socket: { remotePort: 1234 },
  });
  assert.equal(serialized.url, '/api/shared/[redacted]');
  assert.equal(serialized.method, 'GET');
});

test('fitToContext conserva el mensaje más reciente al recortar', () => {
  const messages = Array.from({ length: 4 }, (_, i) => ({
    role: i % 2 === 0 ? 'user' : 'assistant',
    content: `mensaje-${i}-`.padEnd(4000, 'x'),
  }));

  const kept = fitToContext(messages, 512);
  assert.equal(kept.length, 1);
  assert.equal(kept[0], messages[3]);
});

test('fitToContext no toca un historial que cabe', () => {
  const messages = [
    { role: 'user', content: 'hola' },
    { role: 'assistant', content: 'buenas' },
  ];
  assert.deepEqual(fitToContext(messages, 8192), messages);
});

test('fitToContext reserva espacio para el prompt de sistema', () => {
  const messages = Array.from({ length: 8 }, () => ({
    role: 'user' as const,
    content: 'x'.repeat(3000),
  }));
  const withoutSystem = fitToContext(messages, 8192);
  const withSystem = fitToContext(messages, 8192, { systemPrompt: 's'.repeat(6000) });
  assert.ok(
    withSystem.length < withoutSystem.length,
    'el prompt de sistema debe reducir los mensajes que caben',
  );
});

test('countAdmins no cuenta administradores desactivados', () => {
  const before = store.countAdmins();
  const admin = store.createUser({
    username: 'admin.desactivado.test',
    passwordHash: hashPassword('secreto-admin-test'),
    role: 'admin',
  });
  assert.equal(store.countAdmins(), before + 1);
  store.setUserDisabled(admin.id, true);
  assert.equal(store.countAdmins(), before);
});

test('fitToContext siempre conserva al menos un mensaje', () => {
  const huge = [{ role: 'user', content: 'x'.repeat(500_000) }];
  assert.deepEqual(fitToContext(huge, 2048), huge);
});

test('detecta peticiones de Word y PowerPoint en lenguaje natural', () => {
  assert.equal(detectDocumentKind('Genera un informe en Word sobre el cambio climático'), 'docx');
  assert.equal(detectDocumentKind('Prepara una presentación de PowerPoint sobre IA'), 'pptx');
  assert.equal(detectDocumentKind('Hazme un documento en formato .docx'), 'docx');
  assert.equal(detectDocumentKind('Necesito diapositivas para la reunión'), 'pptx');
  assert.equal(detectDocumentKind('Crea un documento sobre PowerPoint'), 'docx');
  assert.equal(detectDocumentKind('Explícame qué es REST'), null);
  assert.equal(detectDocumentKind('Quiero cambiar de word processor'), null);
  assert.equal(detectDocumentKind('/word informe'), 'docx');
  assert.equal(detectDocumentKind('/pptx resumen'), 'pptx');
});

test('los nombres de archivo son seguros y legibles', () => {
  assert.equal(
    safeFilename('Informe de situación: España 2026', 'docx'),
    'informe-de-situacion-espana-2026.docx',
  );
  assert.equal(safeFilename('***', 'pptx'), 'documento.pptx');
});

test('parseMarkdown extrae encabezados, listas, tablas y estilos', () => {
  const blocks = parseMarkdown(
    '# Título\n\nTexto **negrita** y *cursiva*.\n\n- uno\n- dos\n\n| A | B |\n|---|---|\n| 1 | 2 |',
  );
  assert.deepEqual(
    blocks.map((block) => block.type),
    ['heading', 'paragraph', 'list', 'table'],
  );

  const paragraph = blocks[1];
  assert.equal(paragraph.type, 'paragraph');
  if (paragraph.type === 'paragraph') {
    assert.equal(paragraph.text, 'Texto negrita y cursiva.');
    assert.ok(paragraph.runs.some((run) => run.bold && run.text === 'negrita'));
    assert.ok(paragraph.runs.some((run) => run.italic && run.text === 'cursiva'));
  }

  const list = blocks[2];
  assert.equal(list.type, 'list');
  if (list.type === 'list') assert.equal(list.items.length, 2);

  const table = blocks[3];
  assert.equal(table.type, 'table');
  if (table.type === 'table') {
    assert.deepEqual(table.headerText, ['A', 'B']);
    assert.deepEqual(table.rowText, [['1', '2']]);
  }
});

test('extractTitle quita el título del cuerpo y usa un respaldo si no hay encabezados', () => {
  const withTitle = extractTitle(parseMarkdown('# Mi título\n\n## Sección\n\nHola'), 'Respaldo');
  assert.equal(withTitle.title, 'Mi título');
  assert.equal(
    withTitle.blocks.some((block) => block.type === 'heading' && block.depth === 1),
    false,
  );

  const withoutTitle = extractTitle(parseMarkdown('Solo texto'), 'Respaldo');
  assert.equal(withoutTitle.title, 'Respaldo');
});

test('genera archivos .docx y .pptx válidos', async () => {
  const markdown = [
    '# Informe de prueba',
    '',
    '## Introducción',
    '',
    'Un párrafo con **negrita**.',
    '',
    '- Primer punto',
    '- Segundo punto',
    '',
    '| Métrica | Valor |',
    '|---|---|',
    '| Tokens | 42 |',
    '',
    '## Conclusiones',
    '',
    'Todo correcto.',
  ].join('\n');

  const docx = await buildDocx({
    markdown,
    title: 'Informe de prueba',
    model: 'gemma4:e4b-it-qat',
  });
  assert.ok(Buffer.isBuffer(docx));
  assert.deepEqual([...docx.subarray(0, 2)], [0x50, 0x4b]);
  assert.ok(docx.length > 2000);

  const pptx = await buildPptx({
    markdown,
    title: 'Informe de prueba',
    model: 'gemma4:e4b-it-qat',
  });
  assert.ok(Buffer.isBuffer(pptx));
  assert.deepEqual([...pptx.subarray(0, 2)], [0x50, 0x4b]);
  assert.ok(pptx.length > 2000);
});

test('el correo compartido incluye un enlace HTML y un texto plano de respaldo', () => {
  const url = 'https://local.example/s/token-1234567890';
  const mailto = buildShareMailto({ title: 'Prueba <b>', url });
  assert.ok(mailto.startsWith('mailto:?subject='));

  const params = new URL(mailto).searchParams;
  assert.equal(params.get('subject'), 'Conversación compartida: Prueba <b>');
  assert.match(params.get('body') ?? '', /https:\/\/local\.example\/s\/token-1234567890/);
  assert.match(params.get('body') ?? '', /El enlace es público y de solo lectura\./);
  assert.match(params.get('body') ?? '', /IA Local de ETECSA/);

  const html = params.get('html-body') ?? '';
  assert.match(
    html,
    /<a href="https:\/\/local\.example\/s\/token-1234567890">Abrir la conversación en el navegador<\/a>/,
  );
  assert.match(html, /Prueba &lt;b&gt;/);
  assert.match(html, /IA Local de ETECSA/);
});

test('hay al menos 50 tarjetas de sugerencias repartidas por tema', () => {
  assert.ok(PROMPT_CARDS.length >= 50, `solo hay ${PROMPT_CARDS.length} tarjetas`);
  assert.equal(new Set(PROMPT_CARDS.map((card) => card.id)).size, PROMPT_CARDS.length);

  for (const category of PROMPT_CATEGORIES) {
    const count = PROMPT_CARDS.filter((card) => card.category === category).length;
    assert.ok(count >= 5, `${category} solo tiene ${count} tarjetas`);
  }

  for (const card of PROMPT_CARDS) {
    assert.ok(card.title.trim().length > 0);
    assert.ok(card.prompt.trim().length > 40);
  }
});

test('los lotes de sugerencias rotan y mezclan categorías', () => {
  const first = promptBatchAt(0);
  assert.equal(first.length, PROMPT_BATCH_SIZE);
  assert.equal(new Set(first.map((card) => card.category)).size, PROMPT_BATCH_SIZE);

  const second = promptBatchAt(PROMPT_BATCH_SIZE);
  assert.notDeepEqual(
    first.map((card) => card.id),
    second.map((card) => card.id),
  );
  assert.deepEqual(
    promptBatchAt(PROMPT_CARDS.length).map((card) => card.id),
    first.map((card) => card.id),
  );

  const memory = new Map<string, string>();
  const storage = {
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: (key: string, value: string) => {
      memory.set(key, value);
    },
  };
  const a = nextPromptBatch('usuario-1', PROMPT_BATCH_SIZE, storage);
  const b = nextPromptBatch('usuario-1', PROMPT_BATCH_SIZE, storage);
  assert.notDeepEqual(
    a.map((card) => card.id),
    b.map((card) => card.id),
  );
});

test('los documentos descargables usan la paleta corporativa azul', async () => {
  for (const file of ['docx.ts', 'pptx.ts']) {
    const source = await readFile(new URL(`../server/documents/${file}`, import.meta.url), 'utf8');
    assert.match(source, /const ACCENT = '083480'/);
    assert.doesNotMatch(source, /C2653F/i);
  }
});

test('la interfaz usa la paleta corporativa y arranca en tema claro', async () => {
  const css = await readFile(new URL('../src/index.css', import.meta.url), 'utf8');
  for (const token of ['#083480', '#000c42', '#00ccff', '#ffffff', '#000000', '#f4f5f7']) {
    assert.match(css, new RegExp(token, 'i'), `falta ${token} en la paleta`);
  }
  assert.match(css, /--c-accent:\s*var\(--brand-blue\)/);
  assert.match(css, /--c-cyan:\s*var\(--brand-cyan\)/);

  const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(html, /data-theme="light"/);
  assert.match(html, /\/brand\/favicon\.(?:png|gif)/);
});

test('los recursos de marca de ETECSA están disponibles en claro y oscuro', async () => {
  const files = [
    'favicon.png',
    'apple-touch-icon.png',
    'etecsa-logo.png',
    'etecsa-logo-dark.png',
    'etecsa-mark.png',
    'etecsa-mark-dark.png',
  ];

  for (const file of files) {
    const bytes = await readFile(new URL(`../public/brand/${file}`, import.meta.url));
    assert.ok(bytes.length > 500, `${file} está vacío`);
    assert.equal(bytes.subarray(1, 4).toString('latin1'), 'PNG', `${file} no es PNG`);
  }
});

test('el contexto de Docker incluye los recursos de marca de ETECSA', async () => {
  const ignore = await readFile(new URL('../.dockerignore', import.meta.url), 'utf8');
  assert.match(ignore, /^!public\/brand\/\*\.png$/m);
});

test('el saludo depende de la hora del día', () => {
  const at = (hour: number) => greetingFor(new Date(2026, 0, 1, hour, 0, 0));
  assert.equal(at(8), 'Buenos días');
  assert.equal(at(12), 'Buenas tardes');
  assert.equal(at(19), 'Buenas tardes');
  assert.equal(at(21), 'Buenas noches');
});

test('la pregunta de bienvenida no repite las últimas usadas', () => {
  let seed = 0;
  const random = () => {
    seed = (seed + 0.37) % 1;
    return seed;
  };
  const first = pickWelcomeQuestion({ random });
  const second = pickWelcomeQuestion({ recent: [first], random });
  assert.notEqual(second, first);
});

test('sin historial no se usan frases de continuidad', () => {
  for (let i = 0; i < 40; i += 1) {
    const question = pickWelcomeQuestion({ hasHistory: false, random: () => i / 40 });
    assert.ok(!/última vez|pendiente|aquello|ayer/.test(question), question);
  }
});

test('las frases recordadas se guardan por usuario y se limitan a tres', () => {
  const store = new Map<string, string>();
  const storage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
  };
  for (const question of ['a', 'b', 'c', 'd']) rememberQuestion('u1', question, storage);
  assert.deepEqual(readRecentQuestions('u1', storage), ['b', 'c', 'd']);
  assert.deepEqual(readRecentQuestions('u2', storage), []);
});
