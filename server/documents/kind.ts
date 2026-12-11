export type DocumentKind = 'docx' | 'pptx';

const CREATE =
  /\b(cre[ao]r?|crea|gener[ao]r?|genera|haz|hazme|hacer|elabor[ao]r?|elabora|redact[ao]r?|redacta|prepar[ao]r?|prepara|escrib[ei]r?|escribe|confeccion[ao]r?|confecciona|arm[ao]r?|arma|desarroll[ao]r?|desarrolla)\b/i;
const WANT = /\b(necesito|quiero|dame)\b/i;
const DOCX_STRONG = /\b(informe|memoria|curr[ií]culum|curriculum|cv)\b/i;
const DOCX = /\b(word|docx|documento|informe|memoria|curr[ií]culum|curriculum|cv)\b/i;
const PPTX = /\b(powerpoint|pptx|presentaci[oó]n|diapositivas?|slides?|deck)\b/i;
const PPTX_STRONG = /\b(presentaci[oó]n|diapositivas?|slides?|deck)\b/i;
const DOCX_DIRECT = /\b(en|como|formato)\s+\.?(word|docx)\b/i;
const PPTX_DIRECT = /\b(en|como|formato)\s+\.?(powerpoint|pptx)\b/i;
// "un documento sobre PowerPoint" pide un Word, no una presentación.
const DOCX_ABOUT_PPTX =
  /\b(documento|informe|memoria)\b.{0,60}\b(powerpoint|pptx|presentaci[oó]n|diapositivas?)\b/i;

/**
 * Deduce si el usuario pide un .docx o un .pptx a partir de lenguaje natural.
 * Los botones del compositor son el camino determinista; esto es una ayuda.
 */
export function detectDocumentKind(text: string): DocumentKind | null {
  const clean = text.trim();
  if (!clean) return null;

  const slash = /^\/(word|docx|pptx)\b/i.exec(clean);
  if (slash) return slash[1].toLowerCase() === 'pptx' ? 'pptx' : 'docx';

  if (DOCX_DIRECT.test(clean)) return 'docx';
  if (PPTX_DIRECT.test(clean)) return 'pptx';
  if (DOCX_ABOUT_PPTX.test(clean)) return 'docx';
  if (CREATE.test(clean) && DOCX_STRONG.test(clean)) return 'docx';
  if (CREATE.test(clean) && PPTX.test(clean)) return 'pptx';
  if (CREATE.test(clean) && DOCX.test(clean)) return 'docx';
  if (WANT.test(clean) && DOCX_STRONG.test(clean)) return 'docx';
  if (WANT.test(clean) && PPTX_STRONG.test(clean)) return 'pptx';
  return null;
}

export function documentLabel(kind: DocumentKind): string {
  return kind === 'docx' ? 'Word' : 'PowerPoint';
}

export function documentInstruction(kind: DocumentKind): string {
  if (kind === 'pptx') {
    return [
      'Vas a preparar una presentación profesional en PowerPoint.',
      'Devuelve ÚNICAMENTE el contenido en Markdown, sin explicaciones antes ni después.',
      'Cada diapositiva empieza con un título "# ".',
      'Usa viñetas "- " (máximo 6 por diapositiva y textos breves).',
      'Separa las diapositivas con una línea que contenga exactamente ---.',
      'Incluye una diapositiva inicial de título y una final de conclusiones.',
      'No uses tablas, imágenes ni bloques de código salvo que sean imprescindibles.',
      'Escribe en el mismo idioma de la petición del usuario.',
    ].join('\n');
  }

  return [
    'Vas a redactar el contenido completo de un documento de Word profesional.',
    'Devuelve ÚNICAMENTE el contenido en Markdown, sin explicaciones antes ni después.',
    'Empieza con un título principal "# ".',
    'Organiza el contenido con "## " para secciones y "### " para subsecciones.',
    'Usa párrafos claros, listas con "- " y tablas GFM cuando aporten valor.',
    'No incluyas imágenes ni enlaces, ni bloques de código salvo que el contenido lo requiera.',
    'El documento debe ser autocontenido y estar en el mismo idioma de la petición del usuario.',
  ].join('\n');
}

/** Nombre de archivo seguro y legible (sin acentos ni caracteres problemáticos). */
export function safeFilename(title: string, kind: DocumentKind): string {
  const base =
    title
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'documento';
  return `${base}.${kind}`;
}
