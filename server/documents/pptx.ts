import PptxGenJS from 'pptxgenjs';
import { parseMarkdown, type DocBlock } from './parse.ts';

export interface PptxInput {
  markdown: string;
  title?: string;
  model?: string;
  date?: Date;
}

const ACCENT = '083480';
const CYAN = '00CCFF';
const INK = '1F2328';
const BODY = '374151';
const MUTED = '6B7280';
const MAX_BULLETS = 6;

interface SlideContent {
  title: string;
  bullets: string[];
}

function collectSlide(markdown: string): SlideContent {
  const blocks = parseMarkdown(markdown);
  let title = '';
  const bullets: string[] = [];

  for (const block of blocks) {
    if (block.type === 'heading') {
      if (!title) title = block.text;
      else if (block.text.trim()) bullets.push(block.text.trim());
    } else if (block.type === 'list') {
      for (const item of block.items) {
        if (item.text.trim()) bullets.push(item.text.trim());
      }
    } else if (block.type === 'paragraph') {
      if (block.text.trim()) bullets.push(block.text.trim());
    } else if (block.type === 'quote') {
      if (block.text.trim()) bullets.push(block.text.trim());
    } else if (block.type === 'table') {
      const header = block.headerText.join(' · ');
      for (const row of block.rowText) bullets.push(`${header}: ${row.join(' · ')}`);
    } else if (block.type === 'code') {
      const preview = block.text.split('\n').slice(0, 4).join('\n').trim();
      if (preview) bullets.push(preview);
    }
  }

  return { title: title.trim(), bullets };
}

function splitSlides(markdown: string): string[] {
  const byRule = markdown
    .split(/\n\s*---\s*\n/)
    .map((chunk) => chunk.trim())
    .filter(Boolean);
  if (byRule.length > 1) return byRule;

  // Sin separadores: cada encabezado de nivel 1 o 2 inicia una diapositiva.
  const chunks: string[] = [];
  let current: string[] = [];
  for (const line of markdown.split('\n')) {
    if (/^#{1,2}\s+/.test(line) && current.join('\n').trim()) {
      chunks.push(current.join('\n').trim());
      current = [line];
    } else {
      current.push(line);
    }
  }
  if (current.join('\n').trim()) chunks.push(current.join('\n').trim());

  return chunks.length > 1 ? chunks : [markdown.trim()];
}

function findDocumentTitle(markdown: string, fallback: string): string {
  const blocks: DocBlock[] = parseMarkdown(markdown);
  const h1 = blocks.find((block) => block.type === 'heading' && block.depth === 1);
  if (h1 && h1.type === 'heading' && h1.text.trim()) return h1.text.trim();

  const anyHeading = blocks.find((block) => block.type === 'heading');
  if (anyHeading && anyHeading.type === 'heading' && anyHeading.text.trim()) {
    return anyHeading.text.trim();
  }

  return fallback.trim() || 'Presentación';
}

export function pptxTitle(markdown: string, fallback: string): string {
  return findDocumentTitle(markdown, fallback);
}

export async function buildPptx(input: PptxInput): Promise<Buffer> {
  const date = input.date ?? new Date();
  const formattedDate = new Intl.DateTimeFormat('es-ES', { dateStyle: 'long' }).format(date);
  const title = findDocumentTitle(input.markdown, input.title ?? 'Presentación');

  const pptx = new PptxGenJS();
  pptx.layout = 'LAYOUT_WIDE';
  pptx.author = 'IA Local · ETECSA';
  pptx.company = 'ETECSA';
  pptx.title = title;
  pptx.subject = `Presentación generada por IA Local de ETECSA${input.model ? ` con ${input.model}` : ''}`;

  /* Portada */
  const cover = pptx.addSlide();
  cover.background = { color: 'FFFFFF' };
  cover.addShape(pptx.ShapeType.rect, {
    x: 0,
    y: 0,
    w: 0.18,
    h: 7.5,
    fill: { color: ACCENT },
  });
  cover.addShape(pptx.ShapeType.rect, {
    x: 0.18,
    y: 0,
    w: 0.06,
    h: 7.5,
    fill: { color: CYAN },
  });
  cover.addText(title, {
    x: 0.9,
    y: 2.1,
    w: 11.6,
    h: 1.7,
    fontSize: 38,
    bold: true,
    color: INK,
    fontFace: 'Aptos Display',
    valign: 'middle',
  });
  cover.addText(
    `Presentación generada por IA Local de ETECSA${input.model ? ` · ${input.model}` : ''}`,
    {
      x: 0.9,
      y: 3.95,
      w: 11.6,
      h: 0.45,
      fontSize: 14,
      color: MUTED,
    },
  );
  cover.addText(formattedDate, {
    x: 0.9,
    y: 4.4,
    w: 11.6,
    h: 0.4,
    fontSize: 13,
    color: MUTED,
  });

  /* Diapositivas de contenido */
  const chunks = splitSlides(input.markdown);
  let slideNumber = 1;

  const addContentSlide = (content: SlideContent): void => {
    slideNumber += 1;
    const slide = pptx.addSlide();
    slide.background = { color: 'FFFFFF' };

    slide.addShape(pptx.ShapeType.rect, {
      x: 0,
      y: 0,
      w: 13.33,
      h: 0.12,
      fill: { color: ACCENT },
    });

    if (content.title) {
      slide.addText(content.title, {
        x: 0.6,
        y: 0.32,
        w: 12.1,
        h: 0.8,
        fontSize: 26,
        bold: true,
        color: INK,
        fontFace: 'Aptos Display',
        valign: 'middle',
      });
      slide.addShape(pptx.ShapeType.rect, {
        x: 0.6,
        y: 1.16,
        w: 1.1,
        h: 0.05,
        fill: { color: CYAN },
      });
    }

    const items = content.bullets.map((text) => ({
      text,
      options: { bullet: true, breakLine: true },
    }));

    if (items.length) {
      slide.addText(items, {
        x: 0.8,
        y: content.title ? 1.4 : 0.9,
        w: 11.7,
        h: 5.45,
        fontSize: 17,
        color: BODY,
        valign: 'top',
        lineSpacingMultiple: 1.15,
      });
    }

    slide.addText('IA Local · ETECSA', {
      x: 0.6,
      y: 7.08,
      w: 4,
      h: 0.25,
      fontSize: 10,
      color: '9CA3AF',
    });
    slide.addText(String(slideNumber), {
      x: 12.2,
      y: 7.08,
      w: 0.5,
      h: 0.25,
      fontSize: 10,
      color: '9CA3AF',
      align: 'right',
    });
  };

  chunks.forEach((chunk, index) => {
    const content = collectSlide(chunk);
    const repeatsCover = index === 0 && content.title === title;

    // La primera diapositiva suele ser la portada: ya está representada arriba.
    if (repeatsCover && content.bullets.length === 0) return;
    if (!content.title && content.bullets.length === 0) return;

    const slideTitle = repeatsCover ? 'Introducción' : content.title || title;
    if (!content.bullets.length) {
      addContentSlide({ title: slideTitle, bullets: [] });
      return;
    }

    for (let i = 0; i < content.bullets.length; i += MAX_BULLETS) {
      const part = content.bullets.slice(i, i + MAX_BULLETS);
      addContentSlide({
        title: i === 0 ? slideTitle : `${slideTitle} (cont.)`,
        bullets: part,
      });
    }
  });

  const data = await pptx.write({ outputType: 'nodebuffer' });
  if (Buffer.isBuffer(data)) return data;
  return Buffer.from(data as ArrayBuffer);
}
