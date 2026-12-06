import type { ConsolidatedPosition } from '../../portfolio/index.js';
import { type Decimal, dec } from '../../shared/index.js';

/** Isenção de IR em vendas de ações: total vendido no mês até R$ 20 mil (Lei 11.033/04). */
export const STOCK_MONTHLY_EXEMPTION = dec(20000);

export interface SaleTaxRate {
  /** IR+IOF estimado como fração do valor vendido; ausente = não estimável. */
  readonly ratio?: Decimal;
  readonly basis: string;
}

/** Tabela regressiva da renda fixa pelo prazo da aplicação. */
function regressiveRate(issueDate: string | undefined, asOfDate: string): { rate: Decimal; label: string } {
  if (!issueDate) return { rate: dec('0.15'), label: 'alíquota mínima de 15% (data de aplicação desconhecida)' };
  const days = (Date.parse(asOfDate) - Date.parse(issueDate)) / 86_400_000;
  if (days <= 180) return { rate: dec('0.225'), label: '22,5% (até 180 dias)' };
  if (days <= 360) return { rate: dec('0.20'), label: '20% (181 a 360 dias)' };
  if (days <= 720) return { rate: dec('0.175'), label: '17,5% (361 a 720 dias)' };
  return { rate: dec('0.15'), label: '15% (acima de 720 dias)' };
}

/**
 * Estimativa do IR/IOF de vender uma posição, como fração do valor vendido. Ordem das fontes:
 * isenção conhecida > provisão de IR/IOF informada no extrato (bruto − líquido) > ganho sobre o
 * custo × alíquota do tipo. Sem custo nem provisão, não estima (não inventa).
 * Isenção de ações até R$ 20 mil/mês é aplicada pelo motor, que conhece o total vendido no plano.
 */
export function estimateSaleTaxRate(p: ConsolidatedPosition, asOfDate: string): SaleTaxRate {
  const a = p.asset;
  if (a.type === 'CASH') return { ratio: dec(0), basis: 'caixa' };
  if (a.fixedIncome?.taxExempt) return { ratio: dec(0), basis: 'isento de IR' };
  if (p.netValue.compare(p.grossValue) < 0 && !p.grossValue.isZero()) {
    return { ratio: p.grossValue.minus(p.netValue).ratioTo(p.grossValue), basis: 'provisão de IR/IOF do extrato' };
  }
  if (!p.costBasis) {
    return (a.type === 'FIXED_INCOME' || a.type === 'TREASURY' || a.type === 'FUND') && p.netValue.equals(p.grossValue)
      ? { basis: 'IR não estimável (extrato não informa custo nem provisão)' }
      : { basis: 'IR não estimável (custo desconhecido)' };
  }
  const gain = p.grossValue.minus(p.costBasis);
  if (!gain.isPositive()) return { ratio: dec(0), basis: 'sem ganho sobre o custo' };
  const gainShare = gain.ratioTo(p.grossValue);
  switch (a.type) {
    case 'STOCK':
    case 'ETF':
    case 'BDR':
      return { ratio: gainShare.times('0.15'), basis: '15% sobre o ganho' };
    case 'FII':
      return { ratio: gainShare.times('0.20'), basis: '20% sobre o ganho' };
    case 'FIXED_INCOME':
    case 'TREASURY': {
      const { rate, label } = regressiveRate(a.fixedIncome?.issueDate, asOfDate);
      return { ratio: gainShare.times(rate), basis: `tabela regressiva: ${label}` };
    }
    default:
      return { ratio: gainShare.times('0.15'), basis: '15% sobre o ganho (estimativa)' };
  }
}
