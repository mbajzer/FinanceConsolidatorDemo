/**
 * Representação intermediária entre o arquivo bruto e o parser da corretora.
 * Extratores (PDF, OCR, planilha) produzem isto; parsers só consomem isto —
 * nenhum parser lida com bytes de PDF ou com OCR diretamente.
 */
export interface TextPage {
  readonly number: number;
  /** Linhas reconstruídas na ordem de leitura, colunas separadas por 2+ espaços. */
  readonly lines: readonly string[];
}

export interface TextDocument {
  readonly format: 'text';
  readonly origin: 'pdf' | 'ocr';
  readonly pages: readonly TextPage[];
}

export type Cell = string | number | boolean | Date | null;

export interface SpreadsheetDocument {
  readonly format: 'spreadsheet';
  readonly sheets: readonly { readonly name: string; readonly rows: readonly (readonly Cell[])[] }[];
}

export type ExtractedDocument = TextDocument | SpreadsheetDocument;

export const allLines = (doc: TextDocument): string[] => doc.pages.flatMap((p) => p.lines);

/** Texto para detecção: minúsculo, sem acentos, espaços colapsados. */
export function normalizeForMatch(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function documentFingerprintText(doc: ExtractedDocument): string {
  if (doc.format === 'text') return normalizeForMatch(allLines(doc).join('\n'));
  return normalizeForMatch(
    doc.sheets.flatMap((s) => [s.name, ...s.rows.flatMap((r) => r.map((c) => String(c ?? '')))]).join(' '),
  );
}
