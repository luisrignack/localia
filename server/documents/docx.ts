import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  HeadingLevel,
  Packer,
  PageBreak,
  PageNumber,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import { extractTitle, parseMarkdown, type DocBlock, type Run } from './parse.ts';

export interface DocxInput {
  markdown: string;
  title?: string;
  model?: string;
  date?: Date;
}

const ACCENT = '083480';
const INK = '1F2328';
const MUTED = '6B7280';
const LINE = 'D1D5DB';

function runsToTextRuns(runs: Run[]): TextRun[] {
  return runs.map(
    (run) =>
      new TextRun({
        text: run.text,
        bold: run.bold,
        italics: run.italic,
        font: run.code ? 'Consolas' : undefined,
        color: run.code ? ACCENT : undefined,
      }),
  );
}

function tableBorder() {
  return { style: BorderStyle.SINGLE, size: 4, color: LINE };
}

function buildTable(block: Extract<DocBlock, { type: 'table' }>): Table | null {
  if (!block.header.length) return null;

  const cell = (runs: Run[], header: boolean): TableCell =>
    new TableCell({
      shading: header ? { fill: 'F4F5F7' } : undefined,
      margins: { top: 80, bottom: 80, left: 120, right: 120 },
      children: [
        new Paragraph({
          spacing: { before: 0, after: 0 },
          children: runsToTextRuns(header ? runs.map((run) => ({ ...run, bold: true })) : runs),
        }),
      ],
    });

  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: {
      top: tableBorder(),
      bottom: tableBorder(),
      left: tableBorder(),
      right: tableBorder(),
      insideHorizontal: tableBorder(),
      insideVertical: tableBorder(),
    },
    rows: [
      new TableRow({ tableHeader: true, children: block.header.map((runs) => cell(runs, true)) }),
      ...block.rows.map((row) => new TableRow({ children: row.map((runs) => cell(runs, false)) })),
    ],
  });
}

function blockToChildren(block: DocBlock): Array<Paragraph | Table> {
  switch (block.type) {
    case 'heading':
      return [
        new Paragraph({
          heading:
            block.depth === 1
              ? HeadingLevel.HEADING_1
              : block.depth === 2
                ? HeadingLevel.HEADING_2
                : HeadingLevel.HEADING_3,
          children: runsToTextRuns(block.runs),
        }),
      ];

    case 'paragraph':
      return [
        new Paragraph({
          spacing: { after: 140 },
          children: runsToTextRuns(block.runs),
        }),
      ];

    case 'list':
      return block.items.map(
        (item, index) =>
          new Paragraph({
            spacing: { after: 70 },
            ...(block.ordered ? { indent: { left: 420, hanging: 240 } } : { bullet: { level: 0 } }),
            children: [
              ...(block.ordered ? [new TextRun({ text: `${index + 1}. `, bold: true })] : []),
              ...runsToTextRuns(item.runs),
            ],
          }),
      );

    case 'table': {
      const table = buildTable(block);
      return table ? [table, new Paragraph({ spacing: { after: 160 }, children: [] })] : [];
    }

    case 'code': {
      const lines = block.text.split('\n');
      return [
        ...lines.map(
          (line) =>
            new Paragraph({
              spacing: { before: 0, after: 0 },
              shading: { fill: 'F6F8FA' },
              children: [new TextRun({ text: line || ' ', font: 'Consolas', size: 18 })],
            }),
        ),
        new Paragraph({ spacing: { after: 140 }, children: [] }),
      ];
    }

    case 'quote':
      return [
        new Paragraph({
          spacing: { before: 80, after: 140 },
          indent: { left: 360 },
          border: { left: { style: BorderStyle.SINGLE, size: 18, color: ACCENT } },
          children: block.runs.map(
            (run) =>
              new TextRun({
                text: run.text,
                bold: run.bold,
                italics: true,
                font: run.code ? 'Consolas' : undefined,
                color: MUTED,
              }),
          ),
        }),
      ];

    case 'hr':
      return [
        new Paragraph({
          spacing: { before: 80, after: 160 },
          border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: LINE } },
          children: [],
        }),
      ];

    default:
      return [];
  }
}

export function docxTitle(markdown: string, fallback: string): string {
  return extractTitle(parseMarkdown(markdown), fallback).title;
}

export async function buildDocx(input: DocxInput): Promise<Buffer> {
  const date = input.date ?? new Date();
  const formattedDate = new Intl.DateTimeFormat('es-ES', { dateStyle: 'long' }).format(date);

  const parsed = parseMarkdown(input.markdown);
  const { title, blocks } = extractTitle(parsed, input.title ?? 'Documento');

  const cover: Paragraph[] = [
    new Paragraph({
      spacing: { before: 2600 },
      children: [new TextRun({ text: title, bold: true, size: 56, color: INK })],
    }),
    new Paragraph({
      spacing: { before: 180 },
      children: [
        new TextRun({ text: 'Documento generado por IA Local de ETECSA', size: 24, color: MUTED }),
      ],
    }),
    new Paragraph({
      spacing: { before: 60 },
      children: [
        new TextRun({
          text: `${formattedDate}${input.model ? ` · ${input.model}` : ''}`,
          size: 22,
          color: MUTED,
        }),
      ],
    }),
    new Paragraph({ children: [new PageBreak()] }),
  ];

  const body = blocks.flatMap(blockToChildren);

  const footer = new Footer({
    children: [
      new Paragraph({
        alignment: AlignmentType.CENTER,
        children: [
          new TextRun({ text: 'IA Local · ETECSA · Página ', size: 16, color: '9CA3AF' }),
          new TextRun({ children: [PageNumber.CURRENT], size: 16, color: '9CA3AF' }),
          new TextRun({ text: ' de ', size: 16, color: '9CA3AF' }),
          new TextRun({ children: [PageNumber.TOTAL_PAGES], size: 16, color: '9CA3AF' }),
        ],
      }),
    ],
  });

  const doc = new Document({
    creator: 'IA Local · ETECSA',
    title,
    description: `Documento generado por IA Local de ETECSA${input.model ? ` con ${input.model}` : ''}`,
    styles: {
      default: {
        document: { run: { font: 'Calibri', size: 22, color: INK } },
        heading1: {
          run: { font: 'Calibri Light', size: 34, bold: true, color: INK },
          paragraph: { spacing: { before: 320, after: 160 } },
        },
        heading2: {
          run: { font: 'Calibri Light', size: 28, bold: true, color: ACCENT },
          paragraph: { spacing: { before: 280, after: 120 } },
        },
        heading3: {
          run: { font: 'Calibri', size: 24, bold: true, color: INK },
          paragraph: { spacing: { before: 220, after: 100 } },
        },
      },
    },
    sections: [
      {
        properties: {
          page: { margin: { top: 1440, right: 1440, bottom: 1440, left: 1440 } },
        },
        footers: { default: footer },
        children: [...cover, ...body],
      },
    ],
  });

  return Packer.toBuffer(doc);
}
