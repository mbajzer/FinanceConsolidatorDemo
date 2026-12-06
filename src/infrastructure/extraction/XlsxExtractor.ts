import ExcelJS from 'exceljs';
import type { Cell, DocumentExtractor, SourceFile, SpreadsheetDocument } from '../../application/ingestion/index.js';

const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/**
 * Lê .xlsx (exceljs, gratuito) como matriz de células já resolvidas: fórmulas viram o
 * valor calculado, rich text vira texto e células mescladas repetem o valor da principal
 * só na primeira posição (as demais ficam null).
 */
export class XlsxExtractor implements DocumentExtractor {
  readonly name = 'exceljs';

  supports(file: SourceFile): boolean {
    return file.mimeType === XLSX_MIME || file.fileName.toLowerCase().endsWith('.xlsx');
  }

  async extract(file: SourceFile): Promise<SpreadsheetDocument> {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(Buffer.from(file.bytes) as unknown as ExcelJS.Buffer);
    const sheets = workbook.worksheets.map((ws) => {
      const rows: Cell[][] = [];
      for (let r = 1; r <= ws.rowCount; r++) {
        const row = ws.getRow(r);
        const cells: Cell[] = [];
        for (let c = 1; c <= ws.columnCount; c++) {
          const cell = row.getCell(c);
          cells.push(cell.isMerged && cell.master !== cell ? null : toCell(cell.value));
        }
        rows.push(trimTrailingNulls(cells));
      }
      return { name: ws.name, rows };
    });
    return { format: 'spreadsheet', sheets };
  }
}

function toCell(value: ExcelJS.CellValue): Cell {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string') return value.trim() === '' ? null : value.trim();
  if (typeof value === 'number' || typeof value === 'boolean' || value instanceof Date) return value;
  if (typeof value === 'object') {
    if ('richText' in value) return value.richText.map((t) => t.text).join('').trim() || null;
    if ('result' in value) return toCell(value.result as ExcelJS.CellValue); // fórmula
    if ('text' in value) return String(value.text).trim() || null; // hyperlink
    if ('error' in value) return null;
  }
  return String(value);
}

function trimTrailingNulls(cells: Cell[]): Cell[] {
  let end = cells.length;
  while (end > 0 && cells[end - 1] === null) end--;
  return cells.slice(0, end);
}
