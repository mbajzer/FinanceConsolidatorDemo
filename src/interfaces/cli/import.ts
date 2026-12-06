/**
 * Importa extratos para a carteira (parse → revisão → gravação).
 *
 *   npm run import -- <arquivo...> [--parser <key>] [--titular PF|PJ] [--aceitar-avisos] [--reprocessar]
 *
 * Importações com avisos (NEEDS_REVIEW) ficam pendentes até serem reexecutadas com
 * --aceitar-avisos. Reimportar o mesmo arquivo é seguro (idempotente); --reprocessar relê um
 * arquivo já importado com o parser atual e regrava a foto da conta.
 */
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { toSourceFile } from '../../application/ingestion/index.js';
import type { HolderType } from '../../domain/portfolio/index.js';
import { createContainer } from './container.js';

const args = process.argv.slice(2);
const take = (flag: string): string | undefined => {
  const i = args.indexOf(flag);
  return i >= 0 ? args.splice(i, 2)[1] : undefined;
};
const has = (flag: string): boolean => {
  const i = args.indexOf(flag);
  return i >= 0 && args.splice(i, 1).length > 0;
};
const parserKey = take('--parser');
const holder = take('--titular')?.toUpperCase();
const acceptWarnings = has('--aceitar-avisos');
const reprocess = has('--reprocessar');
if (holder && holder !== 'PF' && holder !== 'PJ') throw new Error('--titular deve ser PF ou PJ');
if (args.length === 0) {
  console.error('Uso: npm run import -- <arquivo...> [--parser <key>] [--titular PF|PJ] [--aceitar-avisos]');
  process.exit(1);
}

const c = await createContainer();
let failures = 0;
let committedAny = false;
try {
  for (const path of args) {
    const file = toSourceFile(basename(path), readFileSync(path));
    const imported = await c.importStatement.execute({ userId: c.userId, file, reprocess, ...(parserKey ? { parserKey } : {}) });
    const label = `[${file.fileName}]`;
    if (imported.outcome === 'FAILED') {
      console.log(`${label} FALHOU: ${imported.error}`);
      failures++;
      continue;
    }
    if (imported.outcome === 'DUPLICATE' && imported.record.status === 'COMMITTED') {
      console.log(`${label} já importado anteriormente — nada a fazer`);
      continue;
    }

    const committed = await c.commitImport.execute({
      userId: c.userId,
      importId: imported.record.id,
      acceptWarnings,
      ...(holder ? { holderType: holder as HolderType } : {}),
    });
    if (committed.outcome === 'BLOCKED') {
      console.log(`${label} PENDENTE DE REVISÃO — avisos:\n  - ${committed.warnings.join('\n  - ')}`);
      console.log('  Corrija o arquivo ou reexecute com --aceitar-avisos para gravar assim mesmo.');
      failures++;
    } else if (committed.outcome === 'COMMITTED') {
      committedAny = true;
      const s = committed.summary;
      console.log(
        `${label} gravado: ${s.positionsWritten} posições (${s.positionsReplaced} substituídas), ` +
          `${s.assetsCreated} ativos novos / ${s.assetsReused} reaproveitados, ` +
          `${s.transactionsInserted} transações (${s.transactionsSkipped} já existentes)`,
      );
      for (const n of committed.notes) console.log(`  · ${n}`);
    } else {
      console.log(`${label} já gravado`);
    }
  }
  if (committedAny) {
    // Fatos novos/atualizados dos ativos podem mudar a classificação padrão (overrides preservados).
    await c.classification.refreshDefaults();
    const published = await c.publish.execute(c.userId);
    console.log(`Carteira publicada: ${published.summary.positionsCount} ativos, ${published.summary.pendingCount} pendências.`);
  }
} finally {
  await c.handle.close();
}
process.exitCode = failures > 0 ? 2 : 0;
