/**
 * Carteira consolidada (todas as contas, PF + PJ) por dimensão.
 *
 *   npm run carteira [-- --liquido] [--dimensao ASSET_CLASS|STRATEGY|GEOGRAPHY|LIQUIDITY|CURRENCY]
 */
import { type AllocationDimension, ALLOCATION_DIMENSIONS } from '../../domain/classification/index.js';
import type { AllocationView } from '../../domain/portfolio/index.js';
import type { Money } from '../../domain/shared/index.js';
import { createContainer } from './container.js';

const args = process.argv.slice(2);
const net = args.includes('--liquido');
const dimIndex = args.indexOf('--dimensao');
const only = dimIndex >= 0 ? (args[dimIndex + 1]?.toUpperCase() as AllocationDimension) : undefined;
if (only && !ALLOCATION_DIMENSIONS.includes(only)) throw new Error(`Dimensão inválida: ${only}`);

const TITLES: Record<AllocationDimension, string> = {
  ASSET_CLASS: 'Por classe de ativo',
  STRATEGY: 'Por estratégia',
  RF_INDEXER: 'Renda fixa por indexador',
  GEOGRAPHY: 'Por geografia',
  LIQUIDITY: 'Por liquidez',
  CURRENCY: 'Por moeda (exposição)',
};
const brl = (m: Money) => m.amount.toNumber().toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

const c = await createContainer();
try {
  const result = await c.consolidate.execute(c.userId, { basis: net ? 'NET' : 'GROSS' });
  const { snapshot, views, accounts } = result;
  if (snapshot.positions.length === 0) {
    console.log('Carteira vazia. Importe extratos com: npm run import -- <arquivo...>');
    process.exit(0);
  }
  console.log(`\nCarteira consolidada em ${snapshot.asOfDate} — valores ${net ? 'LÍQUIDOS de IR/IOF' : 'BRUTOS'}`);
  console.log(`Total: ${brl(views.ASSET_CLASS.total)}   (caixa: ${brl(snapshot.cash)}, ${snapshot.positions.length} ativos)\n`);

  console.table(accounts.map((a) => ({ conta: a.label, titular: a.holderType, data: a.asOfDate, bruto: brl(a.grossValue) })));
  for (const w of result.warnings) console.log(`⚠ ${w}`);

  const names = new Map(snapshot.positions.map((p) => [p.asset.id, p.asset.ticker ?? p.asset.name]));
  for (const dim of only ? [only] : ALLOCATION_DIMENSIONS) printView(TITLES[dim], views[dim], names);
} finally {
  await c.handle.close();
}

function printView(title: string, view: AllocationView, names: ReadonlyMap<string, string>) {
  console.log(`\n${title}`);
  console.table(
    view.slices.map((s) => ({ bucket: s.bucket.name, valor: brl(s.value), '%': s.weightPct.toFixed(2), ativos: s.assetIds.length })),
  );
  if (!view.unclassified.isZero() || view.unclassifiedAssetIds.length > 0) {
    const ids = view.unclassifiedAssetIds;
    const list = ids.length > 8 ? `${ids.length} ativos` : ids.map((id) => names.get(id) ?? id).join(', ');
    console.log(`  Não classificado: ${brl(view.unclassified)} — ${list}`);
  }
}
