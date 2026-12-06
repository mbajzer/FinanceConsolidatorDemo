import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import { toSourceFile } from '../../../src/application/ingestion/index.js';
import { XlsxExtractor } from '../../../src/infrastructure/extraction/XlsxExtractor.js';

async function workbookBytes(): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Sua carteira');
  ws.addRow(['Título', null, 'R$ 1.000,00']);
  ws.addRow([{ richText: [{ text: 'Rich ' }, { text: 'Text' }] }, 1234.5, new Date(Date.UTC(2026, 8, 30))]);
  ws.getCell('D2').value = { formula: 'B2*2', result: 2469 };
  ws.addRow(['   ', null, null]);
  ws.mergeCells('A4:C4');
  ws.getCell('A4').value = 'Mesclada';
  return new Uint8Array(await wb.xlsx.writeBuffer());
}

describe('XlsxExtractor', () => {
  it('resolve rich text, fórmulas, datas, vazios e células mescladas', async () => {
    const doc = await new XlsxExtractor().extract(toSourceFile('carteira.xlsx', await workbookBytes()));
    const [sheet] = doc.sheets;
    expect(sheet?.name).toBe('Sua carteira');
    expect(sheet?.rows[0]).toEqual(['Título', null, 'R$ 1.000,00']);
    expect(sheet?.rows[1]).toEqual(['Rich Text', 1234.5, new Date(Date.UTC(2026, 8, 30)), 2469]);
    expect(sheet?.rows[2]).toEqual([]);
    expect(sheet?.rows[3]).toEqual(['Mesclada']); // B4:C4 mescladas → null, aparadas
  });

  it('só aceita xlsx', () => {
    const ex = new XlsxExtractor();
    expect(ex.supports(toSourceFile('a.xlsx', new Uint8Array()))).toBe(true);
    expect(ex.supports(toSourceFile('a.pdf', new Uint8Array()))).toBe(false);
  });
});
