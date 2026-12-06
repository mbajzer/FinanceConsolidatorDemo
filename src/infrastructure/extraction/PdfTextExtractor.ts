import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { DocumentExtractor, SourceFile, TextDocument, TextPage } from '../../application/ingestion/index.js';

interface PositionedText {
  readonly str: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
}

/** Itens com |Δy| menor que isso pertencem à mesma linha visual. */
const LINE_TOLERANCE = 2.5;

/**
 * Extrai texto de PDFs com camada de texto (pdfjs-dist, gratuito), reconstruindo as
 * linhas pela posição dos itens. Lacunas largas viram 2+ espaços, preservando colunas
 * para os parsers baseados em regex.
 */
export class PdfTextExtractor implements DocumentExtractor {
  readonly name = 'pdfjs';

  supports(file: SourceFile): boolean {
    return file.mimeType === 'application/pdf';
  }

  async extract(file: SourceFile): Promise<TextDocument> {
    // pdfjs transfere (detacha) o buffer recebido — passamos uma cópia.
    const task = getDocument({
      data: new Uint8Array(file.bytes),
      useSystemFonts: true,
      verbosity: 0,
    });
    const pdf = await task.promise;
    try {
      const pages: TextPage[] = [];
      for (let n = 1; n <= pdf.numPages; n++) {
        const page = await pdf.getPage(n);
        const content = await page.getTextContent();
        const items: PositionedText[] = [];
        for (const item of content.items) {
          if (!('str' in item) || !item.str.trim()) continue;
          items.push({ str: item.str, x: item.transform[4] as number, y: item.transform[5] as number, width: item.width });
        }
        pages.push({ number: n, lines: toLines(items) });
        page.cleanup();
      }
      return { format: 'text', origin: 'pdf', pages };
    } finally {
      await task.destroy();
    }
  }
}

function toLines(items: PositionedText[]): string[] {
  const sorted = [...items].sort((a, b) => b.y - a.y || a.x - b.x);
  const rows: PositionedText[][] = [];
  for (const item of sorted) {
    const row = rows.at(-1);
    if (row && Math.abs((row[0] as PositionedText).y - item.y) <= LINE_TOLERANCE) row.push(item);
    else rows.push([item]);
  }
  return rows.map((row) => {
    row.sort((a, b) => a.x - b.x);
    let line = '';
    let prevEnd: number | undefined;
    let charWidth = 4;
    for (const item of row) {
      if (item.str.length > 0 && item.width > 0) charWidth = item.width / item.str.length;
      if (prevEnd !== undefined) {
        const gap = item.x - prevEnd;
        line += gap > charWidth * 1.5 ? '  ' : gap > charWidth * 0.2 ? ' ' : '';
      }
      line += item.str;
      prevEnd = item.x + item.width;
    }
    return line.replace(/\s+$/, '');
  });
}
