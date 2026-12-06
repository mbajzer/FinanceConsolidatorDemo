import type { Cell } from '../../../application/ingestion/index.js';
import { normalizeForMatch } from '../../../application/ingestion/index.js';
import { dec } from '../../../domain/shared/index.js';
import { parseBrDate, parseBrDecimal } from './br-format.js';

/** Texto da célula (números viram string; vazio = undefined). */
export function cellText(cell: Cell | undefined): string | undefined {
  if (cell === null || cell === undefined) return undefined;
  if (cell instanceof Date) return cell.toISOString().slice(0, 10);
  const text = String(cell).trim();
  return text === '' ? undefined : text;
}

/** Valor numérico: aceita número nativo do Excel ou texto formatado em pt-BR ("R$ 1.234,56", "4,96"). */
export function cellDecimal(cell: Cell | undefined): string | undefined {
  if (typeof cell === 'number') return Number.isFinite(cell) ? dec(String(cell)).toString() : undefined;
  return parseBrDecimal(cellText(cell));
}

/** Data: Date nativo do Excel ou "dd/mm/aaaa". */
export function cellDate(cell: Cell | undefined): string | undefined {
  if (cell instanceof Date) return cell.toISOString().slice(0, 10);
  return parseBrDate(cellText(cell)?.slice(0, 10));
}

/**
 * Linha de dados lida pelo NOME da coluna (cabeçalho normalizado), não pela posição:
 * cada seção de um relatório pode ter colunas diferentes e em ordem diferente.
 */
export class HeaderMappedRow {
  constructor(
    private readonly columns: ReadonlyMap<string, number>,
    readonly cells: readonly Cell[],
  ) {}

  static columnsOf(headerRow: readonly Cell[]): Map<string, number> {
    const map = new Map<string, number>();
    headerRow.forEach((cell, i) => {
      const label = cellText(cell);
      if (label) map.set(normalizeForMatch(label), i);
    });
    return map;
  }

  has(label: string): boolean {
    return this.columns.has(normalizeForMatch(label));
  }

  raw(label: string): Cell | undefined {
    const i = this.columns.get(normalizeForMatch(label));
    return i === undefined ? undefined : this.cells[i];
  }

  text(label: string): string | undefined {
    return cellText(this.raw(label));
  }

  decimal(label: string): string | undefined {
    return cellDecimal(this.raw(label));
  }

  date(label: string): string | undefined {
    return cellDate(this.raw(label));
  }
}
