import { dec, sum } from '../../domain/shared/index.js';
import type { ParsedStatement } from './ParsedStatement.js';

/** Diferença máxima tolerada entre Σ posições e o total informado no extrato. */
const TOLERANCE = dec('1.00');

/** Confere se o parser capturou todas as linhas: Σ grossValue deve bater com o total do extrato. */
export function reconcileTotals(parsed: ParsedStatement): string[] {
  if (!parsed.reportedTotal || parsed.positions.length === 0) return [];
  const captured = sum(parsed.positions.map((p) => dec(p.grossValue)));
  const reported = dec(parsed.reportedTotal);
  const diff = captured.minus(reported).abs();
  return diff.gt(TOLERANCE)
    ? [`Soma das posições (${captured.toFixed(2)}) difere do total do extrato (${reported.toFixed(2)}) em ${diff.toFixed(2)}`]
    : [];
}
