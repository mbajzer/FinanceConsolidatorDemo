/**
 * Objetivo (target allocation) de uma carteira — PF e PJ são separadas.
 *
 *   npm run objetivo                                   → mostra os objetivos vigentes
 *   npm run objetivo -- --gerar PF [arquivo] [--dimensoes RF_INDEXER,STRATEGY] [--sobrescrever]
 *                                                      → modelo com os % atuais (default data/objetivo-PF.csv);
 *                                                        não sobrescreve um arquivo existente sem --sobrescrever
 *   npm run objetivo -- --aplicar data/objetivo-PF.csv → valida (soma 100% por dimensão) e salva
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import { toSourceFile } from '../../application/ingestion/index.js';
import { type AllocationDimension, ALLOCATION_DIMENSIONS } from '../../domain/classification/index.js';
import type { Goal } from '../../domain/goal/index.js';
import { HOLDER_TYPES, type HolderType } from '../../domain/portfolio/index.js';
import { CsvExtractor } from '../../infrastructure/extraction/CsvExtractor.js';
import { createContainer } from './container.js';
import { type GoalTemplateRow, parseGoalCsv, renderGoalCsv, targetsOf } from './goalCsv.js';

const DEFAULT_DIMENSIONS: AllocationDimension[] = ['RF_INDEXER', 'STRATEGY'];
// Travas escolhidas pelo usuário (13/10/2026): previdência, FMP-FGTS e cripto nunca são vendidos.
const DEFAULT_LOCKED_TYPES = ['PENSION', 'CRYPTO'];
const DEFAULT_LOCKED_NAMES = ['FMP', 'FGTS'];

const args = process.argv.slice(2);
const overwrite = args.includes('--sobrescrever') && args.splice(args.indexOf('--sobrescrever'), 1).length > 0;
const take = (flag: string) => {
  const i = args.indexOf(flag);
  return i >= 0 ? args.splice(i, 2)[1] : undefined;
};
const dims = (take('--dimensoes')?.split(',').map((d) => d.trim().toUpperCase()) ?? DEFAULT_DIMENSIONS) as AllocationDimension[];
for (const d of dims) if (!ALLOCATION_DIMENSIONS.includes(d)) throw new Error(`Dimensão inválida: ${d}`);

const c = await createContainer();
try {
  if (args[0] === '--gerar') {
    const holder = (args[1]?.toUpperCase() ?? 'PF') as HolderType;
    if (!HOLDER_TYPES.includes(holder)) throw new Error('Carteira deve ser PF ou PJ');
    const file = args[2] ?? `data/objetivo-${holder}.csv`;
    if (existsSync(file) && !overwrite) {
      throw new Error(`${file} já existe (pode conter alvos que você preencheu). Use --sobrescrever para gerar de novo, ` +
        'ou acrescente as linhas novas manualmente.');
    }
    const current = await c.goals.activeGoal(c.userId, holder);
    const saved = targetsOf(current);
    const { views } = await c.consolidate.execute(c.userId, { holderType: holder });
    const rows: GoalTemplateRow[] = [];
    for (const d of dims) {
      const weights = new Map(views[d].slices.map((s) => [s.bucket.code, s.weightPct.toFixed(2)]));
      for (const b of await c.classification.buckets(c.userId, d)) {
        const prior = saved.get(`${d}:${b.code}`);
        rows.push({
          dimension: d, code: b.code, name: b.name, currentPct: weights.get(b.code) ?? '0',
          ...(prior ? { targetPct: prior.targetPct, ...(prior.minPct ? { minPct: prior.minPct } : {}), ...(prior.maxPct ? { maxPct: prior.maxPct } : {}) } : {}),
        });
      }
      if (!views[d].unclassified.isZero()) {
        console.log(`Atenção: ${d} tem ${views[d].unclassifiedAssetIds.length} ativo(s) não classificado(s) na carteira ${holder} (ficam fora dos motores).`);
      }
    }
    writeFileSync(file, renderGoalCsv({
      holderType: holder,
      name: current?.name ?? `Objetivo ${holder}`,
      bandPct: current?.rebalanceBand.points.toString() ?? '5',
      minOrderAmount: current?.minOrderAmount.amount.toString() ?? '1000',
      allowLossSales: current?.allowLossSales ?? false,
      lockedTypes: current?.locks.assetTypes ?? DEFAULT_LOCKED_TYPES,
      lockedNames: current?.locks.namePatterns ?? DEFAULT_LOCKED_NAMES,
      rows,
    }));
    console.log(`Modelo gerado em ${file} com os % atuais da carteira ${holder} (coluna atual_pct).`);
    console.log('Preencha alvo_pct (cada dimensão somando 100%) e aplique com: npm run objetivo -- --aplicar ' + file);
  } else if (args[0] === '--aplicar') {
    const file = args[1];
    if (!file) throw new Error('Informe o arquivo: npm run objetivo -- --aplicar data/objetivo-PF.csv');
    const doc = await new CsvExtractor().extract(toSourceFile(basename(file), readFileSync(file)));
    const definition = parseGoalCsv(doc.sheets[0]?.rows ?? []);
    const goal = await c.goals.saveGoal(c.userId, definition);
    console.log(`Objetivo da carteira ${goal.holderType} salvo.`);
    print(goal);
  } else {
    for (const h of HOLDER_TYPES) {
      const goal = await c.goals.activeGoal(c.userId, h);
      if (goal) print(goal);
      else console.log(`Carteira ${h}: sem objetivo (npm run objetivo -- --gerar ${h})`);
    }
  }
} catch (err) {
  console.error(err instanceof Error ? err.message : String(err));
  process.exitCode = 2;
} finally {
  await c.handle.close();
}

function print(goal: Goal) {
  console.log(`\n${goal.name} — carteira ${goal.holderType}`);
  console.log(`  Banda ±${goal.rebalanceBand.points} p.p. | ordem mínima R$ ${goal.minOrderAmount.amount.toFixed(2)} | ` +
    `venda com prejuízo: ${goal.allowLossSales ? 'sim' : 'não'}`);
  console.log(`  Travas: ${[...goal.locks.assetTypes, ...goal.locks.namePatterns].join(', ') || 'nenhuma'}`);
  for (const t of goal.targets.values()) {
    console.log(`  ${t.dimension}: ${t.entries.filter((e) => !e.target.points.isZero()).map((e) => `${e.bucket.name} ${e.target.points}%`).join(' | ')}`);
  }
}
