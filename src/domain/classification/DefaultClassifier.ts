import type { Asset } from '../asset/index.js';
import type { AllocationDimension } from './Taxonomy.js';

/** Códigos dos buckets padrão do sistema (seed da migration 0001). */
export type BucketCode = string;
export type Classification = Partial<Record<AllocationDimension, BucketCode>>;

/** Dimensões estáveis: persistidas em asset_classifications (com override do usuário). */
export const STATIC_DIMENSIONS = ['ASSET_CLASS', 'STRATEGY', 'RF_INDEXER', 'GEOGRAPHY', 'CURRENCY'] as const satisfies readonly AllocationDimension[];

/** ETFs de renda fixa da B3 e seu indexador (o tipo vem como ETF/OTHER, sem termos de RF). */
const FIXED_INCOME_ETFS: Readonly<Record<string, 'POS_FIXADO' | 'PREFIXADO' | 'INFLACAO'>> = {
  LFTS11: 'POS_FIXADO', LFTB11: 'POS_FIXADO',
  IRFM11: 'PREFIXADO', FIXA11: 'PREFIXADO',
  IMAB11: 'INFLACAO', B5P211: 'INFLACAO', IB5M11: 'INFLACAO', IMBB11: 'INFLACAO',
};

/**
 * ETFs da B3 com exposição internacional. Sem cadastro externo de ativos, uma lista curta
 * e explícita é melhor que inferir pelo nome; fora dela, ETF listado = Brasil.
 */
export const GLOBAL_B3_ETFS: ReadonlySet<string> = new Set([
  'IVVB11', 'SPXI11', 'WRLD11', 'TECK11', 'NASD11', 'ACWI11', 'EURP11', 'XINA11', 'ASIA11', 'BNDX11',
  'GOLD11', 'USDB11', 'HASH11', 'QBTC11', 'BITH11', 'ETHE11', 'NDIV11', 'SMAC11',
]);
const GOLD_ETFS = new Set(['GOLD11']);
const CRYPTO_ETFS = new Set(['HASH11', 'QBTC11', 'BITH11', 'ETHE11']);

const BANK_PAPERS = new Set(['CDB', 'RDB', 'LCA', 'LCI', 'LCD', 'LIG', 'LC', 'LF', 'LFS', 'LH']);
const CREDIT_PAPERS = new Set(['CRA', 'CRI', 'DEB', 'CPR', 'CCB']);

const norm = (s: string | undefined) =>
  (s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();

/**
 * Regras padrão de classificação por dimensão. Não "chuta": o que não reconhece fica sem
 * bucket e aparece como não classificado na consolidação, para o usuário decidir
 * (o override do usuário sempre prevalece sobre estas regras).
 *
 * LIQUIDITY é dinâmica (depende da data: um título se aproxima do vencimento) e por isso
 * é calculada na consolidação via `classifyLiquidity`, não persistida.
 */
export function classifyAsset(asset: Asset): Classification {
  const assetClass = classifyAssetClass(asset);
  const global = isGlobal(asset, assetClass);
  // Exposição cambial: declarada > listado global (USD) > fundo global só se o nome disser
  // "dólar" (pode ser hedgeado — na dúvida, fica para o usuário) > moeda do ativo.
  const exposure = asset.exposureCurrency
    ?? (!global ? asset.currency : asset.type !== 'FUND' ? 'USD' : fundCurrency(asset.name));
  const rfIndexer = classifyFixedIncomeIndexer(asset, assetClass);
  return {
    ...(assetClass ? { ASSET_CLASS: assetClass } : {}),
    ...withStrategy(asset, assetClass),
    ...(rfIndexer ? { RF_INDEXER: rfIndexer } : {}),
    // Geografia é fato objetivo: independe de a classe ser conhecida.
    ...(global ? { GEOGRAPHY: 'GLOBAL' } : asset.currency === 'BRL' ? { GEOGRAPHY: 'LOCAL' } : {}),
    ...(exposure === 'BRL' || exposure === 'USD' ? { CURRENCY: exposure } : {}),
  };
}

function classifyAssetClass(asset: Asset): BucketCode | undefined {
  const ticker = asset.ticker?.toUpperCase();
  const name = norm(asset.name);
  const category = norm(asset.sourceCategory);
  const paper = norm(asset.fixedIncome?.paper);

  if (ticker && GOLD_ETFS.has(ticker)) return 'ALTERNATIVOS';
  if (ticker && CRYPTO_ETFS.has(ticker)) return 'CRIPTO';
  if (ticker && GLOBAL_B3_ETFS.has(ticker)) return 'ETF_INTERNACIONAL'; // inclui WRLD11 listado como "Ações"

  switch (asset.type) {
    case 'TREASURY':
      return 'TESOURO';
    case 'FIXED_INCOME':
      if (BANK_PAPERS.has(paper)) return 'RF_BANCARIA';
      if (CREDIT_PAPERS.has(paper)) return 'CREDITO_PRIVADO';
      return undefined;
    case 'STOCK':
      return 'ACOES_BR';
    case 'FII':
      return 'FII';
    case 'ETF':
      return asset.exposureCurrency && asset.exposureCurrency !== 'BRL' ? 'ETF_INTERNACIONAL' : 'ACOES_BR';
    case 'BDR':
      return 'ETF_INTERNACIONAL';
    case 'CRYPTO':
      return 'CRIPTO';
    case 'CASH':
      return 'CAIXA';
    case 'PENSION':
      return 'PREVIDENCIA';
    case 'FUND':
      return classifyFund(name, category, asset);
    default:
      return undefined;
  }
}

/** Fundos: categoria da corretora primeiro (mais confiável), depois o nome/sufixo CVM. */
function classifyFund(name: string, category: string, asset: Asset): BucketCode | undefined {
  if (/GLOBAL|INTERNACIONAL|EXTERIOR/.test(category) || (asset.exposureCurrency && asset.exposureCurrency !== 'BRL')) {
    return 'ETF_INTERNACIONAL';
  }
  if (/ALTERNATIV/.test(category) || /\bOURO\b|\bGOLD\b/.test(name)) return 'ALTERNATIVOS';
  if (/RENDA VARIAVEL|ACOES/.test(category)) return 'ACOES_BR';
  if (/MULTIMERCADO/.test(category)) return 'MULTIMERCADO';
  if (/POS-?FIXADO|INFLACAO|PREFIXADO|RENDA FIXA/.test(category)) return 'FUNDOS_RF';
  if (/\bFIA\b|\bACOES\b|\bFMP\b|FGTS/.test(name)) return 'ACOES_BR';
  if (/FICFIM|\bFIM\b|MULTIMERCADO|\bMM\b|\bMULTI\b/.test(name)) return 'MULTIMERCADO';
  if (/\bRF\b|FIRF|RENDA FIXA|DEBENTURE|CREDITO|\bCP\b|\bDI\b|IMA-?B/.test(name)) return 'FUNDOS_RF';
  return undefined;
}

const NOT_FIXED_INCOME_CLASSES = new Set(['ACOES_BR', 'FII', 'ETF_INTERNACIONAL', 'MULTIMERCADO', 'CRIPTO', 'ALTERNATIVOS', 'CAIXA']);

/**
 * Indexação da renda fixa local: pós (CDI/Selic), pré ou inflação (IPCA/IGP-M).
 * Ordem das evidências: indexador do título > ETF de RF conhecido > categoria da corretora >
 * nome do fundo (IMA-B, IRF-M, DI...). Ativos que não são renda fixa recebem FORA_RF, para a
 * dimensão somar 100% da carteira. Renda fixa internacional fica em FORA_RF (o fator de risco é
 * crédito/câmbio global, não a curva local). Sem evidência → sem bucket (vira pendência).
 */
function classifyFixedIncomeIndexer(asset: Asset, assetClass: BucketCode | undefined): BucketCode | undefined {
  const ticker = asset.ticker?.toUpperCase();
  if (ticker && FIXED_INCOME_ETFS[ticker]) return FIXED_INCOME_ETFS[ticker];

  switch (asset.fixedIncome?.indexer) {
    case 'CDI':
    case 'SELIC':
      return 'POS_FIXADO';
    case 'PRE':
      return 'PREFIXADO';
    case 'IPCA':
    case 'IGPM':
      return 'INFLACAO';
  }

  const isFixedIncome = asset.type === 'FIXED_INCOME' || asset.type === 'TREASURY' || assetClass === 'FUNDOS_RF'
    || (asset.type === 'PENSION' && /\bFIRF\b|\bRF\b|RENDA FIXA|POS-?FIXADO|INFLACAO|PREFIXADO/.test(`${norm(asset.name)} ${norm(asset.sourceCategory)}`));
  if (!isFixedIncome) {
    if (assetClass && NOT_FIXED_INCOME_CLASSES.has(assetClass)) return 'FORA_RF';
    if (asset.type === 'PENSION' && /\bFIM\b|MULTI|\bFIA\b|ACOES/.test(`${norm(asset.name)} ${norm(asset.sourceCategory)}`)) return 'FORA_RF';
    return undefined;
  }

  const category = norm(asset.sourceCategory);
  if (/POS-?FIXADO/.test(category)) return 'POS_FIXADO';
  if (/PRE-?FIXADO|PREFIXADO/.test(category)) return 'PREFIXADO';
  if (/INFLACAO/.test(category)) return 'INFLACAO';

  const name = norm(asset.name);
  // IMA-Geral = carteira teórica com títulos pós, pré e IPCA: multi-indexador por definição.
  if (/IMA-?G\b|IMA[- ]GERAL/.test(name)) return 'MULTI_INDEXADOR';
  if (/IMA-?B|\bIPCA\b|INFLA|JURO REAL/.test(name)) return 'INFLACAO';
  if (/IRF-?M|PREFIXAD/.test(name)) return 'PREFIXADO';
  if (/\bDI\b|\bCDI\b|SELIC|REFERENCIADO/.test(name)) return 'POS_FIXADO';
  return undefined;
}

/** Fundo global: "BRL"/"hedge" no nome = classe com hedge cambial; "dólar"/"USD" = exposto. */
function fundCurrency(name: string): 'BRL' | 'USD' | undefined {
  const n = norm(name);
  if (/\bBRL\b|HEDGE/.test(n)) return 'BRL';
  if (/\bDOLAR\b|\bUSD\b/.test(n)) return 'USD';
  return undefined;
}

function isGlobal(asset: Asset, assetClass: BucketCode | undefined): boolean {
  if (asset.exposureCurrency && asset.exposureCurrency !== 'BRL') return true;
  if (assetClass === 'ETF_INTERNACIONAL') return true;
  // "IE" = Investimento no Exterior (fundos BRL com carteira global).
  return asset.type === 'FUND' && /\bIE\b/.test(norm(asset.name));
}

/**
 * Estratégia é a dimensão mais subjetiva: as regras dão um ponto de partida razoável
 * (inflação = proteção, FII/crédito = renda, RV/MM = crescimento, D+0/D+1 pós = liquidez).
 */
function withStrategy(asset: Asset, assetClass: BucketCode | undefined): Classification {
  const indexer = asset.fixedIncome?.indexer;
  const days = asset.liquidityDays;
  const strategy = ((): BucketCode | undefined => {
    if (assetClass === 'CAIXA') return 'LIQUIDEZ';
    if (assetClass === 'ALTERNATIVOS') return 'PROTECAO';
    if (indexer === 'IPCA' || indexer === 'IGPM') return 'PROTECAO';
    if (assetClass === 'TESOURO' || assetClass === 'RF_BANCARIA') {
      if ((indexer === 'CDI' || indexer === 'SELIC') && days !== undefined && days <= 1) return 'LIQUIDEZ';
      return 'RENDA_PASSIVA';
    }
    if (assetClass === 'CREDITO_PRIVADO' || assetClass === 'FII') return 'RENDA_PASSIVA';
    if (assetClass === 'FUNDOS_RF') return days !== undefined && days <= 1 ? 'LIQUIDEZ' : 'RENDA_PASSIVA';
    if (assetClass && ['ACOES_BR', 'ETF_INTERNACIONAL', 'MULTIMERCADO', 'CRIPTO'].includes(assetClass)) return 'CRESCIMENTO';
    return undefined; // previdência e "outros": depende do fundo/objetivo → usuário decide
  })();
  return strategy ? { STRATEGY: strategy } : {};
}

const LISTED = new Set(['STOCK', 'FII', 'ETF', 'BDR']);

/**
 * Faixa de liquidez na data `asOfDate`: prazo de resgate declarado (D+N) ou, para renda fixa
 * sem liquidez diária, o tempo até o vencimento. Listados liquidam em D+2.
 */
export function classifyLiquidity(asset: Asset, asOfDate: string): BucketCode | undefined {
  if (asset.type === 'CASH' || asset.type === 'CRYPTO') return 'D0_D1';
  let days = asset.liquidityDays;
  // Listados na B3 (pelo tipo ou pelo formato do ticker) liquidam em D+2.
  if (days === undefined && (LISTED.has(asset.type) || /^[A-Z]{4}\d{1,2}$/.test(asset.ticker ?? ''))) days = 2;
  if (days === undefined && asset.fixedIncome?.maturityDate) days = daysBetween(asOfDate, asset.fixedIncome.maturityDate);
  if (days === undefined) return undefined;
  if (days <= 1) return 'D0_D1';
  if (days <= 30) return 'D2_D30';
  if (days <= 365) return 'D31_D365';
  return 'ACIMA_365';
}

function daysBetween(fromIso: string, toIso: string): number {
  return Math.max(0, Math.round((Date.parse(`${toIso}T00:00:00Z`) - Date.parse(`${fromIso}T00:00:00Z`)) / 86_400_000));
}
