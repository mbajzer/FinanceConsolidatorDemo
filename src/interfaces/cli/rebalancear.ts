/**
 * Motor de realocação (rebalanceamento autofinanciado: vendas pagam as compras).
 *
 *   npm run rebalancear -- [--carteira PF|PJ] [--total] [--liquido]
 *
 * Padrão: só age se algum bucket estiver fora da banda e só vende o que está acima do alvo.
 * --total: leva tudo o mais perto possível do alvo, mesmo dentro da banda.
 */
import { HOLDER_TYPES, type HolderType } from '../../domain/portfolio/index.js';
import { Money } from '../../domain/shared/index.js';
import { createContainer } from './container.js';
import { brl, printPlan } from './printPlan.js';

const args = process.argv.slice(2);
const i = args.indexOf('--carteira');
const holder = (i >= 0 ? args[i + 1]?.toUpperCase() : 'PF') as HolderType;
if (!HOLDER_TYPES.includes(holder)) {
  console.error('Uso: npm run rebalancear -- [--carteira PF|PJ] [--total] [--liquido]');
  process.exit(1);
}
const mode = args.includes('--total') ? 'FULL' : 'BAND_ONLY';

const c = await createContainer();
try {
  const { plan, goal, warnings } = await c.recommendations.rebalance(c.userId, holder, mode, { basis: args.includes('--liquido') ? 'NET' : 'GROSS' });
  console.log(`\nRebalanceamento da carteira ${holder} — "${goal.name}" (posição de ${plan.asOfDate}, modo ${mode === 'FULL' ? 'total' : 'por banda'})`);
  console.log(`Patrimônio: ${brl(plan.total)}`);
  if (plan.withinBands && mode === 'BAND_ONLY') console.log('Todos os buckets estão dentro da banda de tolerância.');
  const sells = plan.orders.filter((o) => o.side === 'SELL');
  if (sells.length > 0) {
    console.log(`Total vendido: ${brl(Money.sum(sells.map((o) => o.amount)))} | IR estimado: ${brl(plan.estimatedTax)}`);
  }
  printPlan(plan, warnings);
} catch (err) {
  console.error(err instanceof Error ? err.message : String(err));
  process.exitCode = 2;
} finally {
  await c.handle.close();
}
