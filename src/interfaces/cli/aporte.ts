/**
 * Motor de novos aportes: como distribuir um valor novo só com compras.
 *
 *   npm run aporte -- <valor> [--carteira PF|PJ] [--liquido]
 *   ex.: npm run aporte -- 50.000,00
 */
import { HOLDER_TYPES, type HolderType } from '../../domain/portfolio/index.js';
import { Money } from '../../domain/shared/index.js';
import { parseBrDecimal } from '../../infrastructure/parsers/shared/br-format.js';
import { createContainer } from './container.js';
import { brl, printPlan } from './printPlan.js';

const args = process.argv.slice(2);
const i = args.indexOf('--carteira');
const holder = (i >= 0 ? args.splice(i, 2)[1]?.toUpperCase() : 'PF') as HolderType;
const net = args.includes('--liquido');
const raw = args.find((a) => !a.startsWith('--'));
const value = raw && (/^\d+(\.\d+)?$/.test(raw) ? raw : parseBrDecimal(raw));
if (!value || !HOLDER_TYPES.includes(holder)) {
  console.error('Uso: npm run aporte -- <valor> [--carteira PF|PJ] [--liquido]');
  process.exit(1);
}

const c = await createContainer();
try {
  const { plan, goal, warnings } = await c.recommendations.contribution(c.userId, holder, Money.of(value), { basis: net ? 'NET' : 'GROSS' });
  console.log(`\nAporte de ${brl(plan.contribution)} na carteira ${holder} — "${goal.name}" (posição de ${plan.asOfDate})`);
  console.log(`Patrimônio após o aporte: ${brl(plan.total)}${plan.unallocated.isZero() ? '' : ` | não alocado: ${brl(plan.unallocated)}`}`);
  printPlan(plan, warnings);
} catch (err) {
  console.error(err instanceof Error ? err.message : String(err));
  process.exitCode = 2;
} finally {
  await c.handle.close();
}
