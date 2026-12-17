import { marked } from 'marked';

export interface Run {
  text: string;
  bold?: boolean;
  italic?: boolean;
  code?: boolean;
}

export interface ListItem {
  runs: Run[];
  text: string;
}

export type DocBlock =
  | { type: 'heading'; depth: number; runs: Run[]; text: string }
  | { type: 'paragraph'; runs: Run[]; text: string }
  | { type: 'list'; ordered: boolean; items: ListItem[] }
  | {
      type: 'table';
      header: Run[][];
      rows: Run[][][];
      headerText: string[];
      rowText: string[][];
    }
  | { type: 'code'; text: string; lang: string }
  | { type: 'quote'; runs: Run[]; text: string }
  | { type: 'hr' };

interface MdToken {
  type: string;
  depth?: number;
  text?: string;
  lang?: string;
  ordered?: boolean;
  tokens?: MdToken[];
  items?: MdToken[];
  header?: MdToken[];
  rows?: MdToken[][];
}

function pushRun(out: Run[], run: Run): void {
  if (!run.text) return;
  const prev = out[out.length - 1];
  if (prev && prev.bold === run.bold && prev.italic === run.italic && prev.code === run.code) {
    prev.text += run.text;
  } else {
    out.push({ ...run });
  }
}

function stripHtml(value: string): string {
  return value.replace(/<[^>]*>/g, '');
}

/** Convierte los tokens inline de Markdown en fragmentos con estilo. */
export function runsFromTokens(tokens: MdToken[] | undefined, bold = false, italic = false): Run[] {
  const out: Run[] = [];
  for (const token of tokens ?? []) {
    switch (token.type) {
      case 'text':
        if (token.tokens?.length) out.push(...runsFromTokens(token.tokens, bold, italic));
        else pushRun(out, { text: token.text ?? '', bold, italic });
        break;
      case 'strong':
        out.push(...runsFromTokens(token.tokens, true, italic));
        break;
      case 'em':
        out.push(...runsFromTokens(token.tokens, bold, true));
        break;
      case 'codespan':
        pushRun(out, { text: token.text ?? '', code: true, bold, italic });
        break;
      case 'link':
        out.push(...runsFromTokens(token.tokens, bold, italic));
        break;
      case 'del':
        out.push(...runsFromTokens(token.tokens, bold, italic));
        break;
      case 'image':
        pushRun(out, { text: token.text ?? '', bold, italic: true });
        break;
      case 'br':
        pushRun(out, { text: ' ', bold, italic });
        break;
      case 'html':
        pushRun(out, { text: stripHtml(token.text ?? ''), bold, italic });
        break;
      case 'escape':
        pushRun(out, { text: token.text ?? '', bold, italic });
        break;
      default:
        if (typeof token.text === 'string') pushRun(out, { text: token.text, bold, italic });
        break;
    }
  }
  return out;
}

export function plainRuns(runs: Run[]): string {
  return runs.map((run) => run.text).join('');
}

export function plainTokens(tokens: MdToken[] | undefined): string {
  return plainRuns(runsFromTokens(tokens));
}

/** Quita una valla de código que envuelva todo el documento. */
export function unwrapCodeFence(markdown: string): string {
  const text = markdown.trim();
  const match = /^```[a-zA-Z0-9_-]*\s*\r?\n([\s\S]*?)\r?\n```$/.exec(text);
  return match ? match[1].trim() : text;
}

/** Convierte un Markdown en bloques neutros que Word y PowerPoint saben pintar. */
export function parseMarkdown(markdown: string): DocBlock[] {
  const tokens = marked.lexer(unwrapCodeFence(markdown)) as unknown as MdToken[];
  const blocks: DocBlock[] = [];

  for (const token of tokens) {
    switch (token.type) {
      case 'heading': {
        const runs = runsFromTokens(token.tokens);
        blocks.push({
          type: 'heading',
          depth: Math.min(6, Math.max(1, token.depth ?? 1)),
          runs,
          text: plainRuns(runs),
        });
        break;
      }
      case 'paragraph': {
        const runs = runsFromTokens(token.tokens);
        blocks.push({ type: 'paragraph', runs, text: plainRuns(runs) });
        break;
      }
      case 'list': {
        const items = (token.items ?? []).map((item) => {
          const runs = runsFromTokens(item.tokens);
          return { runs, text: plainRuns(runs) || item.text || '' };
        });
        blocks.push({ type: 'list', ordered: Boolean(token.ordered), items });
        break;
      }
      case 'table': {
        const header = (token.header ?? []).map((cell) => runsFromTokens(cell.tokens));
        const rows = (token.rows ?? []).map((row) =>
          row.map((cell) => runsFromTokens(cell.tokens)),
        );
        blocks.push({
          type: 'table',
          header,
          rows,
          headerText: (token.header ?? []).map((cell) => plainRuns(runsFromTokens(cell.tokens))),
          rowText: (token.rows ?? []).map((row) =>
            row.map((cell) => plainRuns(runsFromTokens(cell.tokens))),
          ),
        });
        break;
      }
      case 'code':
        blocks.push({ type: 'code', text: token.text ?? '', lang: token.lang ?? '' });
        break;
      case 'blockquote': {
        const runs = runsFromTokens(token.tokens);
        blocks.push({ type: 'quote', runs, text: plainRuns(runs) || token.text || '' });
        break;
      }
      case 'hr':
        blocks.push({ type: 'hr' });
        break;
      case 'html': {
        const text = stripHtml(token.text ?? '').trim();
        if (text) blocks.push({ type: 'paragraph', runs: [{ text }], text });
        break;
      }
      default:
        break;
    }
  }

  return blocks;
}

/** Extrae el primer encabezado de nivel 1 (o el primero disponible). */
export function extractTitle(
  blocks: DocBlock[],
  fallback: string,
): { title: string; blocks: DocBlock[] } {
  const index = blocks.findIndex((block) => block.type === 'heading' && block.depth === 1);
  if (index >= 0) {
    const block = blocks[index];
    const title = block.type === 'heading' ? block.text : '';
    if (title.trim()) return { title: title.trim(), blocks: blocks.filter((_, i) => i !== index) };
  }

  const firstHeading = blocks.findIndex((block) => block.type === 'heading');
  if (firstHeading >= 0) {
    const block = blocks[firstHeading];
    const title = block.type === 'heading' ? block.text : '';
    if (title.trim())
      return { title: title.trim(), blocks: blocks.filter((_, i) => i !== firstHeading) };
  }

  return { title: fallback.trim() || 'Documento', blocks };
}
