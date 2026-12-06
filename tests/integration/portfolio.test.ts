import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type ParsedStatement, ParsedStatementSchema, toSourceFile } from '../../src/application/ingestion/index.js';
import { ClassificationService, CommitImportUseCase, ConsolidatePortfolioUseCase } from '../../src/application/portfolio/index.js';
import { DaycovalConsolidatedParser } from '../../src/infrastructure/parsers/daycoval/DaycovalConsolidatedParser.js';
import { InterConsolidatedReportParser } from '../../src/infrastructure/parsers/inter/InterConsolidatedReportParser.js';
import { InterFixedIncomePositionParser } from '../../src/infrastructure/parsers/inter/InterFixedIncomePositionParser.js';
import { type DbHandle, createDb } from '../../src/infrastructure/persistence/drizzle/client.js';
import { ensureLocalUser } from '../../src/infrastructure/persistence/drizzle/localUser.js';
import { DrizzlePortfolioRepository } from '../../src/infrastructure/persistence/drizzle/repositories/DrizzlePortfolioRepository.js';
import { DrizzleStatementImportRepository } from '../../src/infrastructure/persistence/drizzle/repositories/DrizzleStatementImportRepository.js';
import { daycovalStatement } from '../fixtures/daycoval.js';
import { interPfReport } from '../fixtures/inter-pf.js';
import { interPjStatement } from '../fixtures/inter-pj.js';

let handle: DbHandle;
let userId: string;
let imports: DrizzleStatementImportRepository;
let commit: CommitImportUseCase;
let consolidate: ConsolidatePortfolioUseCase;
let classification: ClassificationService;
let seq = 0;

beforeEach(async () => {
  handle = createDb({ pgliteDir: 'memory://' });
  await handle.migrate();
  userId = await ensureLocalUser(handle.db);
  imports = new DrizzleStatementImportRepository(handle.db);
  const portfolio = new DrizzlePortfolioRepository(handle.db);
  commit = new CommitImportUseCase(imports, portfolio);
  consolidate = new ConsolidatePortfolioUseCase(portfolio);
  classification = new ClassificationService(portfolio);
}, 60_000);

afterEach(async () => {
  await handle?.close();
});

/** Simula a etapa 1 (arquivo → PARSED/NEEDS_REVIEW) e grava. */
async function importAndCommit(parsed: ParsedStatement, opts: { acceptWarnings?: boolean } = {}) {
  const record = await imports.create({ userId, file: toSourceFile(`f${++seq}.pdf`, new TextEncoder().encode(String(seq))) });
  const valid = ParsedStatementSchema.parse(parsed);
  await imports.markParsed(record.id, { parsed: valid, status: valid.warnings.length ? 'NEEDS_REVIEW' : 'PARSED' });
  return commit.execute({ userId, importId: record.id, ...opts });
}

/** A fixture tem uma nota com resgate parcial (aviso de revisão); aqui o aviso já foi revisado. */
const interPj = (o?: Parameters<typeof interPjStatement>[0]) => ({
  ...new InterFixedIncomePositionParser().parse(interPjStatement(o)),
  warnings: [],
});
const daycoval = () => new DaycovalConsolidatedParser().parse(daycovalStatement());

describe('gravação na carteira + consolidação', () => {
  it('consolida contas PF e PJ: total, contas e visões por dimensão', async () => {
    expect((await importAndCommit(interPj())).outcome).toBe('COMMITTED');
    expect((await importAndCommit(daycoval())).outcome).toBe('COMMITTED');

    const r = await consolidate.execute(userId);
    // Inter PJ: 15.300 + 6.300 = 21.600 | Daycoval: 35.240 + fundo 2.500 = 37.740
    expect(r.views.ASSET_CLASS.total.amount.toString()).toBe('59340');
    expect(r.accounts.map((a) => [a.label, a.holderType])).toEqual([
      ['Banco Daycoval PF', 'PF'],
      ['Banco Inter PJ ******766', 'PJ'],
    ]);
    const byCode = Object.fromEntries(r.views.ASSET_CLASS.slices.map((s) => [s.bucket.code, s.value.amount.toString()]));
    // RF bancária: Inter PJ 21.600 (2 CDBs + LCA) + Daycoval 29.000 (3 CDBs + LCA); crédito: CRA + CRI + DEB
    expect(byCode).toMatchObject({ RF_BANCARIA: '50600', CREDITO_PRIVADO: '6240' });
    // Inter PJ é liquidez diária; LIQUIDITY calculada na data da carteira.
    expect(r.views.LIQUIDITY.slices.find((s) => s.bucket.code === 'D0_D1')).toBeDefined();
    expect(r.snapshot.positions.find((p) => p.asset.name.startsWith('LCA PJ'))?.holderTypes).toEqual(['PJ']);
  });

  it('nova foto da conta substitui a anterior: ativo resgatado some da carteira atual', async () => {
    await importAndCommit(interPj());
    // Mês seguinte: a 1ª nota foi resgatada (linha some) e o restante é a nova foto.
    const next = interPj({ firstNoteLine: '' });
    const later: ParsedStatement = { ...next, referenceDate: '2026-10-31', warnings: [], reportedTotal: undefined } as ParsedStatement;
    const result = await importAndCommit(later);
    expect(result).toMatchObject({ outcome: 'COMMITTED', summary: { positionsReplaced: 0, assetsReused: 2 } });

    const r = await consolidate.execute(userId);
    expect(r.snapshot.asOfDate).toBe('2026-10-31');
    expect(r.snapshot.positions).toHaveLength(2);
    expect(r.views.ASSET_CLASS.total.amount.toString()).toBe('11400'); // 5.100 + 6.300
  });

  it('reimportar a mesma conta/data substitui (não duplica)', async () => {
    await importAndCommit(interPj());
    const again = await importAndCommit(interPj());
    expect(again).toMatchObject({ outcome: 'COMMITTED', summary: { positionsReplaced: 3, positionsWritten: 3, assetsCreated: 0 } });
    expect((await consolidate.execute(userId)).views.ASSET_CLASS.total.amount.toString()).toBe('21600');
  });

  it('importação com avisos só é gravada com aceite explícito', async () => {
    const withWarning = { ...interPj(), warnings: ['algo estranho'] };
    expect(await importAndCommit(withWarning)).toEqual({ outcome: 'BLOCKED', warnings: ['algo estranho'] });
    expect((await importAndCommit(withWarning, { acceptWarnings: true })).outcome).toBe('COMMITTED');
  });

  it('transações deduplicadas entre importações do mesmo relatório', async () => {
    const report = new InterConsolidatedReportParser().parse(interPfReport());
    expect(await importAndCommit(report)).toMatchObject({ summary: { transactionsInserted: 2, transactionsSkipped: 0 } });
    expect(await importAndCommit(report)).toMatchObject({ summary: { transactionsInserted: 0, transactionsSkipped: 2 } });
  });

  it('override do usuário prevalece e sobrevive ao recálculo das regras padrão', async () => {
    await importAndCommit(daycoval());
    const fundCode = async () =>
      (await consolidate.execute(userId)).snapshot.positions.find((p) => p.asset.name === 'FUNDO EXEMPLO FMP')?.buckets.ASSET_CLASS?.code;
    expect(await fundCode()).toBe('ACOES_BR'); // padrão: FMP = ações

    await classification.override(userId, 'FUNDO EXEMPLO', 'ASSET_CLASS', 'MULTIMERCADO');
    expect(await fundCode()).toBe('MULTIMERCADO');
    await classification.refreshDefaults();
    expect(await fundCode()).toBe('MULTIMERCADO');

    await classification.override(userId, 'FUNDO EXEMPLO', 'ASSET_CLASS', null);
    expect(await fundCode()).toBe('ACOES_BR');
  });

  it('override de liquidez substitui o cálculo dinâmico', async () => {
    await importAndCommit(daycoval());
    const liquidity = async () =>
      (await consolidate.execute(userId)).snapshot.positions.find((p) => p.asset.name === 'FUNDO EXEMPLO FMP')?.buckets.LIQUIDITY?.code;
    expect(await liquidity()).toBeUndefined(); // fundo sem prazo de resgate no extrato
    await classification.override(userId, 'FUNDO EXEMPLO', 'LIQUIDITY', 'ACIMA_365');
    expect(await liquidity()).toBe('ACIMA_365');
  });

  it('ativo do mesmo ticker em duas instituições é UM ativo na consolidação', async () => {
    const report = new InterConsolidatedReportParser().parse(interPfReport()); // ABCD11 = 990
    await importAndCommit(report);
    const other: ParsedStatement = {
      parser: { key: 'x', version: '1' }, institution: { name: 'Corretora Y' }, account: {}, kind: 'POSITION',
      referenceDate: '2026-09-30', transactions: [], warnings: [], notes: [],
      positions: [{ name: 'ABCD11', ticker: 'ABCD11', assetType: 'FII', currency: 'BRL', quantity: '10', grossValue: '1000' }],
    };
    await importAndCommit(other);
    const fii = (await consolidate.execute(userId)).snapshot.positions.filter((p) => p.asset.ticker === 'ABCD11');
    expect(fii).toHaveLength(1);
    expect(fii[0]?.grossValue.amount.toString()).toBe('1990');
    expect(fii[0]?.accountIds).toHaveLength(2);
    expect(fii[0]?.quantity).toBeUndefined(); // Inter não informa quantidade: não dá para somar
  });

  it('reprocessamento: ativo de RF reaproveitado ganha categoria/termos novos sem perder decisões', async () => {
    const report = new InterConsolidatedReportParser().parse(interPfReport());
    const lci = (r: ParsedStatement) => r.positions.find((p) => p.name === 'LCI LIQUIDEZ 6 MESES');
    // Versão antiga do parser: categoria = papel ("LCI"), sem evidência de indexador.
    const old: ParsedStatement = { ...report, positions: report.positions.map((p) => (p === lci(report) ? { ...p, sourceCategory: 'LCI' } : p)) };
    await importAndCommit(old);
    const rfOf = async () =>
      (await consolidate.execute(userId)).snapshot.positions.find((p) => p.asset.name === 'LCI LIQUIDEZ 6 MESES')?.buckets.RF_INDEXER?.code;
    expect(await rfOf()).toBeUndefined();

    // Decisão do usuário registrada antes do reprocessamento.
    const assetId = (await consolidate.execute(userId)).snapshot.positions.find((p) => p.asset.name === 'LCI LIQUIDEZ 6 MESES')!.asset.id;
    await new DrizzlePortfolioRepository(handle.db).setLiquidityDays(assetId, 180);

    // Parser corrigido: "Pós-fixado" + uma isenção diferente que NÃO deve sobrescrever o fato já gravado.
    const fixed = { ...report, positions: report.positions.map((p) => (p === lci(report) ? { ...p, fixedIncome: { ...p.fixedIncome, taxExempt: false } } : p)) };
    await importAndCommit(fixed);
    await classification.refreshDefaults();
    expect(await rfOf()).toBe('POS_FIXADO');
    const after = (await consolidate.execute(userId)).snapshot.positions.find((p) => p.asset.id === assetId);
    expect(after?.asset.liquidityDays).toBe(180);
    expect(after?.asset.fixedIncome?.taxExempt).toBe(true);
  });

  it('sinaliza conta com foto defasada', async () => {
    await importAndCommit(daycoval()); // 30/09
    await importAndCommit({ ...interPj(), referenceDate: '2026-10-20' });
    const r = await consolidate.execute(userId);
    expect(r.warnings).toEqual([expect.stringMatching(/Banco Daycoval PF: posição de 2026-09-30, 20 dias/)]);
  });
});
