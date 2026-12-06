import { describe, expect, it } from 'vitest';
import { type ParsedStatement, ParsedStatementSchema } from '../../../src/application/ingestion/index.js';
import { NormalizationError, assetIdentityKey, normalizeStatement, treasuryCode } from '../../../src/application/portfolio/index.js';
import type { Asset } from '../../../src/domain/asset/index.js';
import { BRL } from '../../../src/domain/shared/index.js';
import { DaycovalConsolidatedParser } from '../../../src/infrastructure/parsers/daycoval/DaycovalConsolidatedParser.js';
import { InterConsolidatedReportParser } from '../../../src/infrastructure/parsers/inter/InterConsolidatedReportParser.js';
import { daycovalStatement } from '../../fixtures/daycoval.js';
import { interPfReport } from '../../fixtures/inter-pf.js';

const opts = { importId: 'imp-1', userId: 'u-1' };
const a = (x: Partial<Omit<Asset, 'id'>> & Pick<Asset, 'type' | 'name'>): Omit<Asset, 'id'> => ({ currency: BRL, ...x });

describe('assetIdentityKey', () => {
  it('mesmo ativo em corretoras diferentes tem a mesma chave; ISIN tem prioridade', () => {
    expect(assetIdentityKey(a({ type: 'STOCK', name: 'PETR4', ticker: 'petr4' }), 'XP')).toBe('TICKER:PETR4');
    expect(assetIdentityKey(a({ type: 'STOCK', name: 'PETR4', ticker: 'PETR4' }), 'Inter')).toBe('TICKER:PETR4');
    expect(assetIdentityKey(a({ type: 'FUND', name: 'X', isin: 'lu0000000001', ticker: 'X' }), 'BTG')).toBe('ISIN:LU0000000001');
    expect(assetIdentityKey(a({ type: 'FUND', name: 'Fundo Açaí  FIM' }), 'XP')).toBe('FUND:FUNDO ACAI FIM');
  });

  it('títulos públicos: código + vencimento, independentemente do nome usado pela corretora', () => {
    expect(treasuryCode('NTNB PRINC ago/2040')).toBe('NTN-B-PRINC');
    expect(treasuryCode('Tesouro IPCA+ 2040')).toBe('NTN-B-PRINC');
    expect(treasuryCode('NTN-B1 dez/2054')).toBe('NTN-B1');
    expect(treasuryCode('LFT mar/2027')).toBe('LFT');
    const lft = (name: string) => a({ type: 'TREASURY', name, fixedIncome: { maturityDate: '2027-03-01', fgcCovered: false } });
    expect(assetIdentityKey(lft('LFT mar/2027'), 'XP')).toBe(assetIdentityKey(lft('Tesouro Selic 2027'), 'BTG'));
  });

  it('renda fixa privada: por instituição — nota quando houver, senão termos; sem vencimento, o nome', () => {
    const cdb = a({ type: 'FIXED_INCOME', name: 'CDB', fixedIncome: { paper: 'CDB', issuer: 'Banco X', indexer: 'CDI', rate: '110', maturityDate: '2027-01-01', fgcCovered: true } });
    expect(assetIdentityKey(cdb, 'Inter', '123')).toBe('FI:INTER:REF:123');
    expect(assetIdentityKey(cdb, 'Daycoval')).toBe('FI:DAYCOVAL:CDB:BANCO X:CDI::110::2027-01-01');
    expect(assetIdentityKey(cdb, 'Daycoval')).not.toBe(assetIdentityKey(cdb, 'BTG'));
    const lci = (name: string) => a({ type: 'FIXED_INCOME', name, fixedIncome: { paper: 'LCI', fgcCovered: true } });
    expect(assetIdentityKey(lci('LCI LIQUIDEZ 6 MESES'), 'Inter')).not.toBe(assetIdentityKey(lci('LCI LIQUIDEZ 9 MESES'), 'Inter'));
  });
});

describe('normalizeStatement', () => {
  it('identifica, classifica (sem LIQUIDITY) e gera a conta', () => {
    const parsed = ParsedStatementSchema.parse(new DaycovalConsolidatedParser().parse(daycovalStatement()));
    const n = normalizeStatement(parsed, opts);
    expect(n.asOfDate).toBe('2026-09-30');
    expect(n.account).toEqual({ holderType: 'PF', label: 'Banco Daycoval PF' });
    expect(n.assets).toHaveLength(8);
    const cdb = n.assets.find((x) => x.asset.name.startsWith('CDB BANCO EXEMPLO S/A · 110%'));
    expect(cdb?.asset.fixedIncome).toMatchObject({ paper: 'CDB', fgcCovered: true });
    expect(cdb?.classification).toEqual({ ASSET_CLASS: 'RF_BANCARIA', STRATEGY: 'LIQUIDEZ', RF_INDEXER: 'POS_FIXADO', GEOGRAPHY: 'LOCAL', CURRENCY: 'BRL' });
    expect(n.assets.every((x) => !('LIQUIDITY' in x.classification))).toBe(true);
  });

  it('saldo em conta vira posição de caixa; override de titular prevalece', () => {
    const parsed: ParsedStatement = {
      parser: { key: 'k', version: '1' }, institution: { name: 'Corretora X' }, account: {}, kind: 'POSITION',
      referenceDate: '2026-09-30', cashBalance: '150.5', positions: [], transactions: [], warnings: [], notes: [],
    };
    const n = normalizeStatement(parsed, { ...opts, holderType: 'PJ' });
    expect(n.account.holderType).toBe('PJ');
    expect(n.positions).toEqual([expect.objectContaining({ identityKey: 'CASH:BRL:SALDO EM CONTA', grossValue: '150.5', netValue: '150.5' })]);
    expect(n.positions[0]?.quantity).toBeUndefined();
  });

  it('agrega linhas do mesmo ativo; custo só se todas as linhas o tiverem', () => {
    const line = (gross: string, cost?: string) => ({
      name: 'PETR4', ticker: 'PETR4', assetType: 'STOCK' as const, currency: 'BRL', quantity: '10', grossValue: gross, ...(cost ? { costBasis: cost } : {}),
    });
    const base = { parser: { key: 'k', version: '1' }, institution: { name: 'X' }, account: {}, kind: 'POSITION' as const, referenceDate: '2026-09-30', transactions: [], warnings: [], notes: [] };
    const both = normalizeStatement({ ...base, positions: [line('300', '200'), line('300', '250')] }, opts);
    expect(both.positions[0]).toMatchObject({ quantity: '20', costBasis: '450', avgCost: '22.5', grossValue: '600' });
    expect(both.notes).toEqual(expect.arrayContaining([expect.stringMatching(/2 linhas do mesmo ativo/)]));
    const partial = normalizeStatement({ ...base, positions: [line('300', '200'), line('300')] }, opts);
    expect(partial.positions[0]?.costBasis).toBeUndefined();
  });

  it('transações: ativo pelo ticker e dedupe key estável (eventos idênticos numerados)', () => {
    const parsed = ParsedStatementSchema.parse(new InterConsolidatedReportParser().parse(interPfReport()));
    const n1 = normalizeStatement(parsed, opts);
    const n2 = normalizeStatement(parsed, { ...opts, importId: 'imp-2' });
    expect(n1.transactions.map((t) => t.identityKey)).toEqual(['TICKER:BEXM39', 'TICKER:ABCD11']);
    expect(n1.transactions.map((t) => t.dedupeKey)).toEqual(n2.transactions.map((t) => t.dedupeKey));

    const dup = { ...parsed, transactions: [parsed.transactions[0]!, parsed.transactions[0]!] };
    const keys = normalizeStatement(dup, opts).transactions.map((t) => t.dedupeKey);
    expect(new Set(keys).size).toBe(2);
  });

  it('exige data de referência', () => {
    const parsed = ParsedStatementSchema.parse(new DaycovalConsolidatedParser().parse(daycovalStatement()));
    const { referenceDate: _omit, ...withoutDate } = parsed;
    expect(() => normalizeStatement(withoutDate as ParsedStatement, opts)).toThrow(NormalizationError);
  });
});
