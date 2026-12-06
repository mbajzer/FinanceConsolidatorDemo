import { describe, expect, it } from 'vitest';
import type { Asset } from '../../../src/domain/asset/index.js';
import { classifyAsset, classifyLiquidity } from '../../../src/domain/classification/index.js';
import { BRL, USD } from '../../../src/domain/shared/index.js';

const asset = (a: Partial<Asset> & Pick<Asset, 'type' | 'name'>): Asset => ({ id: 'x', currency: BRL, ...a });
const fi = (paper: string, extra: Partial<NonNullable<Asset['fixedIncome']>> = {}) =>
  asset({ type: 'FIXED_INCOME', name: paper, fixedIncome: { paper, fgcCovered: false, ...extra } });

describe('classifyAsset — classe, estratégia, geografia, moeda', () => {
  it.each([
    ['CDB pós com liquidez diária', fi('CDB', { indexer: 'CDI' }), { liquidityDays: 0 }, 'RF_BANCARIA', 'LIQUIDEZ'],
    ['LCA prefixada', fi('LCA', { indexer: 'PRE' }), {}, 'RF_BANCARIA', 'RENDA_PASSIVA'],
    ['CRA IPCA+', fi('CRA', { indexer: 'IPCA' }), {}, 'CREDITO_PRIVADO', 'PROTECAO'],
    ['Tesouro Selic', asset({ type: 'TREASURY', name: 'LFT', fixedIncome: { indexer: 'SELIC', fgcCovered: false } }), { liquidityDays: 1 }, 'TESOURO', 'LIQUIDEZ'],
    ['NTN-B', asset({ type: 'TREASURY', name: 'NTN-B', fixedIncome: { indexer: 'IPCA', fgcCovered: false } }), {}, 'TESOURO', 'PROTECAO'],
    ['Ação', asset({ type: 'STOCK', name: 'PETR4', ticker: 'PETR4' }), {}, 'ACOES_BR', 'CRESCIMENTO'],
    ['FII', asset({ type: 'FII', name: 'HGLG11', ticker: 'HGLG11' }), {}, 'FII', 'RENDA_PASSIVA'],
    ['Cripto', asset({ type: 'CRYPTO', name: 'Bitcoin', ticker: 'BTC' }), {}, 'CRIPTO', 'CRESCIMENTO'],
    ['Caixa', asset({ type: 'CASH', name: 'Saldo' }), {}, 'CAIXA', 'LIQUIDEZ'],
  ])('%s', (_label, base, extra, assetClass, strategy) => {
    const c = classifyAsset({ ...base, ...extra });
    expect(c.ASSET_CLASS).toBe(assetClass);
    expect(c.STRATEGY).toBe(strategy);
  });

  it('ETF global da B3 é internacional mesmo quando a corretora o lista como "Ações" (WRLD11)', () => {
    expect(classifyAsset(asset({ type: 'STOCK', name: 'WRLD11', ticker: 'WRLD11' }))).toEqual({
      ASSET_CLASS: 'ETF_INTERNACIONAL', STRATEGY: 'CRESCIMENTO', RF_INDEXER: 'FORA_RF', GEOGRAPHY: 'GLOBAL', CURRENCY: 'USD',
    });
    expect(classifyAsset(asset({ type: 'ETF', name: 'BOVA11', ticker: 'BOVA11' })).ASSET_CLASS).toBe('ACOES_BR');
    expect(classifyAsset(asset({ type: 'ETF', name: 'GOLD11', ticker: 'GOLD11' })).ASSET_CLASS).toBe('ALTERNATIVOS');
  });

  it('fundos: categoria da corretora primeiro, depois nome/sufixo', () => {
    expect(classifyAsset(asset({ type: 'FUND', name: 'Safra Debêntures Incentivadas CP FIC FIM', sourceCategory: 'Inflação' })).ASSET_CLASS).toBe('FUNDOS_RF');
    expect(classifyAsset(asset({ type: 'FUND', name: 'ACE CAPITAL FICFIM' })).ASSET_CLASS).toBe('MULTIMERCADO');
    expect(classifyAsset(asset({ type: 'FUND', name: 'REAL INVESTOR FIA' })).ASSET_CLASS).toBe('ACOES_BR');
    expect(classifyAsset(asset({ type: 'FUND', name: 'Trend Ouro Dólar FIF Multi RL', sourceCategory: 'Alternativos' })).ASSET_CLASS).toBe('ALTERNATIVOS');
    expect(classifyAsset(asset({ type: 'FUND', name: 'Fundo Sem Pista' })).ASSET_CLASS).toBeUndefined();
  });

  it('exposição cambial de fundo global: só classifica com evidência no nome', () => {
    const global = (name: string) => classifyAsset(asset({ type: 'FUND', name, sourceCategory: 'Renda Variável Global' }));
    expect(global('Trend S&P 500 Dolar FIF em Ações RL').CURRENCY).toBe('USD');
    expect(global('Oaktree Global Credit BRL FIC FIM').CURRENCY).toBe('BRL');
    expect(global('Wellington Asia Technology Advisory FIA RL').CURRENCY).toBeUndefined();
    expect(classifyAsset(asset({ type: 'FUND', name: 'X FICFIM', exposureCurrency: USD })).GEOGRAPHY).toBe('GLOBAL');
  });

  it('previdência e "outros" não recebem estratégia automática', () => {
    expect(classifyAsset(asset({ type: 'PENSION', name: 'Prev RF' })).STRATEGY).toBeUndefined();
    // "Outros" sem classe: só geografia e moeda (fatos objetivos) são classificadas.
    expect(classifyAsset(asset({ type: 'OTHER', name: 'KDIF11', ticker: 'KDIF11' }))).toEqual({ GEOGRAPHY: 'LOCAL', CURRENCY: 'BRL' });
  });
});

describe('classifyAsset — indexação da renda fixa (RF_INDEXER)', () => {
  const rf = (a: Partial<Asset> & Pick<Asset, 'type' | 'name'>) => classifyAsset(asset(a)).RF_INDEXER;
  const terms = (indexer: NonNullable<Asset['fixedIncome']>['indexer'], paper = 'CDB') => ({ paper, indexer, fgcCovered: false });

  it.each([
    ['CDB % CDI', { type: 'FIXED_INCOME', name: 'CDB', fixedIncome: terms('CDI') }, 'POS_FIXADO'],
    ['Tesouro Selic', { type: 'TREASURY', name: 'LFT mar/2029', fixedIncome: terms('SELIC', undefined) }, 'POS_FIXADO'],
    ['LCA prefixada', { type: 'FIXED_INCOME', name: 'LCA', fixedIncome: terms('PRE', 'LCA') }, 'PREFIXADO'],
    ['LTN', { type: 'TREASURY', name: 'LTN jan/2028', fixedIncome: terms('PRE', undefined) }, 'PREFIXADO'],
    ['CRA IPCA+', { type: 'FIXED_INCOME', name: 'CRA', fixedIncome: terms('IPCA', 'CRA') }, 'INFLACAO'],
    ['NTN-B', { type: 'TREASURY', name: 'NTNB PRINC 2040', fixedIncome: terms('IPCA', undefined) }, 'INFLACAO'],
  ] as const)('%s → %s (pelo indexador do título)', (_l, a, expected) => {
    expect(rf(a as Partial<Asset> & Pick<Asset, 'type' | 'name'>)).toBe(expected);
  });

  it('ETFs de renda fixa da B3 pelo ticker, mesmo sem tipo definido', () => {
    expect(rf({ type: 'OTHER', name: 'LFTS11', ticker: 'LFTS11' })).toBe('POS_FIXADO');
    expect(rf({ type: 'ETF', name: 'IMAB11', ticker: 'IMAB11' })).toBe('INFLACAO');
    expect(rf({ type: 'ETF', name: 'IRFM11', ticker: 'IRFM11' })).toBe('PREFIXADO');
  });

  it('fundos e previdência de RF: categoria da corretora, depois o nome', () => {
    expect(rf({ type: 'FUND', name: 'SPX Seahawk Advisory FIC FIRF CP LP', sourceCategory: 'Pós-Fixado' })).toBe('POS_FIXADO');
    expect(rf({ type: 'FUND', name: 'Safra Debêntures Incentivadas CP FIC FIM', sourceCategory: 'Inflação' })).toBe('INFLACAO');
    expect(rf({ type: 'FUND', name: 'Western Asset Imab5 Ativo FIF RF Resp Ltda', sourceCategory: 'FUNDO' })).toBe('INFLACAO');
    expect(rf({ type: 'PENSION', name: 'Icatu Vanguarda Absoluto II FIRF CP Previdenciário', sourceCategory: 'Pós-Fixado' })).toBe('POS_FIXADO');
    expect(rf({ type: 'FIXED_INCOME', name: 'LCI LIQUIDEZ 6 MESES', sourceCategory: 'Pós-fixado', fixedIncome: { paper: 'LCI', fgcCovered: true } })).toBe('POS_FIXADO');
  });

  it('IMA-Geral é multi-indexador; RF sem indexador identificável fica pendente', () => {
    expect(rf({ type: 'FUND', name: 'Fundo Exemplo IMA-Geral FIRF', sourceCategory: 'FUNDO' })).toBe('MULTI_INDEXADOR');
    expect(rf({ type: 'FUND', name: 'Fundo Exemplo IMA Geral Ativo RF' })).toBe('MULTI_INDEXADOR');
    expect(rf({ type: 'PENSION', name: 'Itau Prev Corporate Platinum III Rf PGBL', sourceCategory: 'PREVIDENCIA' })).toBeUndefined();
  });

  it('o que não é renda fixa local fica em FORA_RF (a dimensão soma 100%)', () => {
    expect(rf({ type: 'STOCK', name: 'PETR4', ticker: 'PETR4' })).toBe('FORA_RF');
    expect(rf({ type: 'FII', name: 'HGLG11', ticker: 'HGLG11' })).toBe('FORA_RF');
    expect(rf({ type: 'CASH', name: 'Saldo em conta' })).toBe('FORA_RF');
    expect(rf({ type: 'FUND', name: 'Oaktree Global Credit BRL FIC FIM', sourceCategory: 'Renda Fixa Global' })).toBe('FORA_RF');
    expect(rf({ type: 'PENSION', name: 'XP Seg Superprev FIM', sourceCategory: 'Multimercados' })).toBe('FORA_RF');
  });

  it('renda fixa sem evidência de indexador fica pendente (não chuta)', () => {
    expect(rf({ type: 'FIXED_INCOME', name: 'LCI LIQUIDEZ 6 MESES', sourceCategory: 'LCI', fixedIncome: { paper: 'LCI', fgcCovered: true } })).toBeUndefined();
    expect(rf({ type: 'OTHER', name: 'KDIF11', ticker: 'KDIF11' })).toBeUndefined();
  });
});

describe('classifyLiquidity — dinâmica pela data', () => {
  const cdb = fi('CDB', { maturityDate: '2027-10-12' });
  it.each([
    ['2026-10-11', 'ACIMA_365'], // 366 dias
    ['2026-10-12', 'D31_D365'], // 365 dias: ainda "até 1 ano"
    ['2027-09-20', 'D2_D30'], // 22 dias
    ['2027-10-12', 'D0_D1'], // vence hoje
  ])('CDB que vence em 12/10/2027, visto em %s → %s', (asOf, expected) => {
    expect(classifyLiquidity(cdb, asOf)).toBe(expected);
  });

  it('prazo declarado, listados (pelo tipo ou ticker), caixa e cripto', () => {
    expect(classifyLiquidity(asset({ type: 'FUND', name: 'F', liquidityDays: 31 }), '2026-10-12')).toBe('D31_D365');
    expect(classifyLiquidity(asset({ type: 'FII', name: 'HGLG11' }), '2026-10-12')).toBe('D2_D30');
    expect(classifyLiquidity(asset({ type: 'OTHER', name: 'KDIF11', ticker: 'KDIF11' }), '2026-10-12')).toBe('D2_D30');
    expect(classifyLiquidity(asset({ type: 'CRYPTO', name: 'BTC' }), '2026-10-12')).toBe('D0_D1');
    expect(classifyLiquidity(asset({ type: 'FUND', name: 'Sem prazo' }), '2026-10-12')).toBeUndefined();
  });
});
