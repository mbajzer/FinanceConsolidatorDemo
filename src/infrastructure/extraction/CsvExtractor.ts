import type { Cell, DocumentExtractor, SourceFile, SpreadsheetDocument } from '../../application/ingestion/index.js';

/**
 * CSV → SpreadsheetDocument (uma "aba" com o nome do arquivo). Pensado para arquivos
 * editados no Excel em português: separador ";" (detectado), aspas RFC 4180, BOM e
 * fallback de UTF-8 para Windows-1252.
 */
export class CsvExtractor implements DocumentExtractor {
  readonly name = 'csv';

  supports(file: SourceFile): boolean {
    return file.mimeType === 'text/csv' || file.fileName.toLowerCase().endsWith('.csv');
  }

  async extract(file: SourceFile): Promise<SpreadsheetDocument> {
    const text = decode(file.bytes).replace(/^﻿/, '');
    const delimiter = detectDelimiter(text);
    return { format: 'spreadsheet', sheets: [{ name: file.fileName, rows: parseCsv(text, delimiter) }] };
  }
}

function decode(bytes: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes); // "Salvar como CSV" do Excel pt-BR
  }
}

/** Delimitador mais frequente na 1ª linha não vazia, fora de aspas. */
function detectDelimiter(text: string): string {
  const firstLine = text.split(/\r?\n/).find((l) => l.trim() !== '') ?? '';
  const unquoted = firstLine.replace(/"[^"]*"/g, '');
  const counts = [';', ',', '\t'].map((d) => ({ d, n: unquoted.split(d).length - 1 }));
  return counts.sort((a, b) => b.n - a.n)[0]?.n ? (counts[0] as { d: string }).d : ';';
}

export function parseCsv(text: string, delimiter: string): Cell[][] {
  const rows: Cell[][] = [];
  let row: Cell[] = [];
  let field = '';
  let quoted = false;
  const endField = () => {
    const value = field.trim();
    row.push(value === '' ? null : value);
    field = '';
  };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i] as string;
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === delimiter) endField();
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      endField();
      rows.push(trimTrailingNulls(row));
      row = [];
    } else field += ch;
  }
  if (field !== '' || row.length > 0) {
    endField();
    rows.push(trimTrailingNulls(row));
  }
  return rows;
}

function trimTrailingNulls(cells: Cell[]): Cell[] {
  let end = cells.length;
  while (end > 0 && cells[end - 1] === null) end--;
  return cells.slice(0, end);
}
