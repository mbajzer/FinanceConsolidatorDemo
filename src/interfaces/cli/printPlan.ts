import type { AllocationDimension } from '../../domain/classification/index.js';
import type { AllocationGap, ContributionPlan, RebalancePlan } from '../../domain/recommendation/index.js';
import type { Money } from '../../domain/shared/index.js';

export const brl = (m: Money) => m.amount.toNumber().toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const pct = (d: { toFixed(n: number): string }) => `${d.toFixed(1).replace('.', ',')}%`;

const DIM_TITLES: Record<AllocationDimension, string> = {
  ASSET_CLASS: 'Classe', STRATEGY: 'Estratégia', RF_INDEXER: 'Renda fixa por indexador',
  GEOGRAPHY: 'Geografia', LIQUIDITY: 'Liquidez', CURRENCY: 'Moeda',
};

export function printPlan(plan: ContributionPlan | RebalancePlan, extraWarnings: readonly string[] = []): void {
  for (const w of [...extraWarnings, ...plan.warnings]) console.log(`⚠ ${w}`);

  if (plan.orders.length === 0) {
    console.log('\nNenhuma ordem sugerida.');
  } else {
    console.log('\nOrdens sugeridas');
    for (const o of plan.orders) {
      console.log(`\n  ${o.side === 'BUY' ? 'COMPRAR' : 'VENDER '} ${brl(o.amount).padStart(16)}  em  ${o.cell.label}${o.cell.virtual ? '  (sem ativo na carteira)' : ''}`);
      console.log(`      por quê: ${o.rationale}`);
      if (o.buyCandidates?.length) {
        console.log(`      ativos que você já tem aqui: ${o.buyCandidates.map((c) => `${c.name} (${brl(c.currentValue)}${c.liquidityDays !== undefined ? `, D+${c.liquidityDays}` : ''})`).join('; ')}`);
      }
      for (const s of o.sells ?? []) {
        const tax = s.estimatedTax ? `IR est. ${brl(s.estimatedTax)}` : 'IR não estimável';
        console.log(`      · vender ${brl(s.amount).padStart(14)} de ${s.name} — ${tax} (${s.taxBasis})${s.notes.length ? ` — ${s.notes.join('; ')}` : ''}`);
      }
    }
  }

  console.log('\nAlocação: atual → após as ordens (alvo)');
  for (const [dim, before] of Object.entries(plan.gapsBefore) as [AllocationDimension, readonly AllocationGap[]][]) {
    const after = new Map((plan.gapsAfter[dim] ?? []).map((g) => [g.bucket.id, g]));
    console.log(`  ${DIM_TITLES[dim]}`);
    for (const g of before) {
      if (g.targetPct.isZero() && g.currentValue.isZero()) continue;
      const a = after.get(g.bucket.id);
      const flag = g.status === 'OVER' ? '▲ acima da banda' : g.status === 'UNDER' ? '▼ abaixo da banda' : '';
      console.log(`    ${g.bucket.name.padEnd(30)} ${pct(g.currentPct).padStart(7)} → ${pct(a?.currentPct ?? g.currentPct).padStart(7)}  (alvo ${pct(g.targetPct)})  ${flag}`);
    }
  }

  if ('blocked' in plan && plan.blocked.length > 0) {
    console.log(`\nPosições que não serão vendidas (${plan.blocked.length}): ${plan.blocked.slice(0, 8).map((b) => `${b.name} (${b.reason})`).join('; ')}${plan.blocked.length > 8 ? '…' : ''}`);
  }
}
