import { sql } from 'drizzle-orm';
import {
  boolean, char, check, date, foreignKey, index, integer, jsonb, numeric, pgTable, pgView, primaryKey,
  smallint, text, timestamp, unique, uniqueIndex, uuid, varchar,
} from 'drizzle-orm/pg-core';
import {
  allocationDimension, assetType, fiIndexer, fiRateType, holderType, importStatus, institutionKind,
  positionSource, statementKind, transactionType,
} from './enums.js';

// Convenções: valores monetários numeric(20,2); quantidades numeric(28,10);
// preços numeric(24,10); percentuais em pontos numeric(7,4). Drizzle os expõe como string
// — a conversão para Decimal/Money acontece nos repositórios.
const money = (name: string) => numeric(name, { precision: 20, scale: 2 });
const qty = (name: string) => numeric(name, { precision: 28, scale: 10 });
const price = (name: string) => numeric(name, { precision: 24, scale: 10 });
const pct = (name: string) => numeric(name, { precision: 7, scale: 4 });
const ccy = (name = 'currency') => char(name, { length: 3 }).notNull().default('BRL');
const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();

// ───────────────────────── Identidade e contas ─────────────────────────

export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(), // = auth.users.id no Supabase
  name: text('name').notNull(),
  baseCurrency: ccy('base_currency'),
  createdAt: createdAt(),
});

export const institutions = pgTable('institutions', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull().unique(),
  cnpj: varchar('cnpj', { length: 14 }),
  kind: institutionKind('kind').notNull(),
  parserKey: text('parser_key'),
});

export const accounts = pgTable(
  'accounts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    institutionId: uuid('institution_id').notNull().references(() => institutions.id),
    holderType: holderType('holder_type').notNull().default('PF'),
    label: text('label').notNull(),
    accountRef: text('account_ref'), // sempre mascarado
    createdAt: createdAt(),
  },
  // holder_type na chave: PF e PJ na mesma instituição sem nº de conta não se fundem.
  (t) => [unique().on(t.userId, t.institutionId, t.holderType, t.accountRef).nullsNotDistinct()],
);

// ───────────────────────── Ativos ─────────────────────────

export const assets = pgTable(
  'assets',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** Chave natural determinística (ISIN:…, TICKER:…, TREASURY:…, FI:…, FUND:…) — dedup entre corretoras. */
    identityKey: text('identity_key').notNull().unique(),
    assetType: assetType('asset_type').notNull(),
    ticker: text('ticker'),
    isin: varchar('isin', { length: 12 }),
    cnpj: varchar('cnpj', { length: 14 }),
    name: text('name').notNull(),
    currency: ccy(),
    liquidityDays: integer('liquidity_days'),
    riskLevel: smallint('risk_level'),
    metadata: jsonb('metadata').notNull().default({}),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('assets_ticker_uq').on(t.ticker).where(sql`${t.ticker} is not null and ${t.assetType} <> 'FIXED_INCOME'`),
    uniqueIndex('assets_isin_uq').on(t.isin).where(sql`${t.isin} is not null`),
    uniqueIndex('assets_fund_cnpj_uq').on(t.cnpj).where(sql`${t.cnpj} is not null and ${t.assetType} in ('FUND','PENSION')`),
    check('assets_risk_level_ck', sql`${t.riskLevel} between 1 and 5`),
    check('assets_liquidity_days_ck', sql`${t.liquidityDays} >= 0`),
  ],
);

/** Extensão 1:1 de `assets` para renda fixa: cada aplicação de CDB é um instrumento próprio. */
export const assetFixedIncome = pgTable('asset_fixed_income', {
  assetId: uuid('asset_id').primaryKey().references(() => assets.id, { onDelete: 'cascade' }),
  // Termos opcionais: extratos nem sempre trazem taxa (Tesouro) ou indexador (LCI "liquidez 6 meses").
  issuer: text('issuer'),
  indexer: fiIndexer('indexer'),
  rateType: fiRateType('rate_type'),
  rate: numeric('rate', { precision: 10, scale: 4 }),
  issueDate: date('issue_date'),
  maturityDate: date('maturity_date'),
  graceDate: date('grace_date'),
  /** null = desconhecido (ex.: debênture sem informação de ser incentivada). */
  taxExempt: boolean('tax_exempt'),
  fgcCovered: boolean('fgc_covered').notNull().default(false),
});

// ───────────────────────── Taxonomia (visões + target allocation) ─────────────────────────

export const allocationBuckets = pgTable(
  'allocation_buckets',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }), // null = padrão do sistema
    dimension: allocationDimension('dimension').notNull(),
    code: text('code').notNull(),
    name: text('name').notNull(),
    parentId: uuid('parent_id'),
    sortOrder: integer('sort_order').notNull().default(0),
  },
  (t) => [
    unique().on(t.userId, t.dimension, t.code).nullsNotDistinct(),
    // Alvo das FKs compostas abaixo: garante que bucket e linha estejam na MESMA dimensão.
    unique('allocation_buckets_id_dimension_uq').on(t.id, t.dimension),
    foreignKey({ columns: [t.parentId], foreignColumns: [t.id], name: 'allocation_buckets_parent_fk' }),
  ],
);

/** 1 bucket por (ativo, dimensão, usuário). user_id null = classificação padrão; preenchido = override. */
export const assetClassifications = pgTable(
  'asset_classifications',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    assetId: uuid('asset_id').notNull().references(() => assets.id, { onDelete: 'cascade' }),
    bucketId: uuid('bucket_id').notNull().references(() => allocationBuckets.id, { onDelete: 'cascade' }),
    dimension: allocationDimension('dimension').notNull(),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }),
  },
  (t) => [
    unique().on(t.assetId, t.dimension, t.userId).nullsNotDistinct(),
    foreignKey({
      columns: [t.bucketId, t.dimension],
      foreignColumns: [allocationBuckets.id, allocationBuckets.dimension],
      name: 'asset_classifications_bucket_dim_fk',
    }),
  ],
);

// ───────────────────────── Objetivos e Target Allocation ─────────────────────────

export const goals = pgTable(
  'goals',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    /** Carteira a que o objetivo se aplica: PF e PJ são geridas separadamente. */
    holderType: holderType('holder_type').notNull().default('PF'),
    name: text('name').notNull(),
    description: text('description'),
    targetAmount: money('target_amount'),
    targetDate: date('target_date'),
    riskProfile: text('risk_profile'),
    minLiquidityAmount: money('min_liquidity_amount'),
    liquidityHorizonDays: integer('liquidity_horizon_days').notNull().default(1),
    rebalanceBandPct: pct('rebalance_band_pct').notNull().default('5'),
    /** Ordem mínima (R$): sugestões menores são descartadas. */
    minOrderAmount: money('min_order_amount').notNull().default('1000'),
    /** Travas de venda: { lockedAssetTypes: AssetType[], lockedNamePatterns: string[], allowLossSales: boolean }. */
    constraints: jsonb('constraints').notNull().default({}),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: createdAt(),
  },
  (t) => [
    // Um objetivo ativo por carteira (PF/PJ) do usuário.
    uniqueIndex('goals_one_active_per_holder_uq').on(t.userId, t.holderType).where(sql`${t.isActive}`),
    check('goals_band_ck', sql`${t.rebalanceBandPct} between 0 and 100`),
  ],
);

export const goalTargetAllocations = pgTable(
  'goal_target_allocations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    goalId: uuid('goal_id').notNull().references(() => goals.id, { onDelete: 'cascade' }),
    dimension: allocationDimension('dimension').notNull(),
    bucketId: uuid('bucket_id').notNull().references(() => allocationBuckets.id),
    targetPct: pct('target_pct').notNull(),
    minPct: pct('min_pct'),
    maxPct: pct('max_pct'),
  },
  (t) => [
    unique().on(t.goalId, t.bucketId),
    foreignKey({
      columns: [t.bucketId, t.dimension],
      foreignColumns: [allocationBuckets.id, allocationBuckets.dimension],
      name: 'gta_bucket_dim_fk',
    }),
    check('gta_target_ck', sql`${t.targetPct} between 0 and 100`),
    check('gta_min_ck', sql`${t.minPct} is null or (${t.minPct} >= 0 and ${t.minPct} <= ${t.targetPct})`),
    check('gta_max_ck', sql`${t.maxPct} is null or (${t.maxPct} <= 100 and ${t.maxPct} >= ${t.targetPct})`),
  ],
);

// ───────────────────────── Ingestão ─────────────────────────

export const statementImports = pgTable(
  'statement_imports',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    accountId: uuid('account_id').references(() => accounts.id),
    fileName: text('file_name').notNull(),
    fileSha256: char('file_sha256', { length: 64 }).notNull(),
    storagePath: text('storage_path'),
    parserKey: text('parser_key'),
    parserVersion: text('parser_version'),
    statementKind: statementKind('statement_kind'),
    referenceDate: date('reference_date'),
    status: importStatus('status').notNull().default('PENDING'),
    rawExtraction: jsonb('raw_extraction'),
    warnings: jsonb('warnings').notNull().default([]),
    error: text('error'),
    createdAt: createdAt(),
  },
  (t) => [unique().on(t.userId, t.fileSha256)],
);

export const transactions = pgTable(
  'transactions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    accountId: uuid('account_id').notNull().references(() => accounts.id),
    assetId: uuid('asset_id').references(() => assets.id),
    importId: uuid('import_id').references(() => statementImports.id, { onDelete: 'set null' }),
    type: transactionType('type').notNull(),
    tradeDate: date('trade_date').notNull(),
    settlementDate: date('settlement_date'),
    quantity: qty('quantity'),
    unitPrice: price('unit_price'),
    grossAmount: money('gross_amount').notNull(),
    fees: money('fees').notNull().default('0'),
    taxes: money('taxes').notNull().default('0'),
    netAmount: money('net_amount').notNull(),
    currency: ccy(),
    fxRate: numeric('fx_rate', { precision: 18, scale: 8 }),
    dedupeKey: text('dedupe_key').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    unique().on(t.accountId, t.dedupeKey),
    index('transactions_user_asset_date_idx').on(t.userId, t.assetId, t.tradeDate),
  ],
);

// ───────────────────────── Posições (série temporal de fotos) ─────────────────────────

export const positions = pgTable(
  'positions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    accountId: uuid('account_id').notNull().references(() => accounts.id),
    assetId: uuid('asset_id').notNull().references(() => assets.id),
    asOfDate: date('as_of_date').notNull(),
    source: positionSource('source').notNull(),
    importId: uuid('import_id').references(() => statementImports.id, { onDelete: 'set null' }),
    /** null = o extrato não informa quantidade (ex.: relatório só com saldo). */
    quantity: qty('quantity'),
    avgCost: price('avg_cost'),
    costBasis: money('cost_basis'),
    marketPrice: price('market_price'),
    grossValue: money('gross_value').notNull(),
    taxEstimate: money('tax_estimate').notNull().default('0'),
    netValue: money('net_value').notNull(),
    currency: ccy(),
    /** Critério do valor bruto (MTM/CURVE) e o valor na curva, quando o extrato traz os dois. */
    pricingMethod: text('pricing_method'),
    curveGrossValue: money('curve_gross_value'),
    curveNetValue: money('curve_net_value'),
  },
  (t) => [
    unique().on(t.accountId, t.assetId, t.asOfDate, t.source),
    index('positions_user_date_idx').on(t.userId, t.asOfDate),
  ],
);

// ───────────────────────── Mercado ─────────────────────────

export const assetPrices = pgTable(
  'asset_prices',
  {
    assetId: uuid('asset_id').notNull().references(() => assets.id, { onDelete: 'cascade' }),
    priceDate: date('price_date').notNull(),
    price: price('price').notNull(),
    source: text('source').notNull(),
  },
  (t) => [primaryKey({ columns: [t.assetId, t.priceDate, t.source] })],
);

export const fxRates = pgTable(
  'fx_rates',
  {
    base: char('base', { length: 3 }).notNull(),
    quote: char('quote', { length: 3 }).notNull(),
    rateDate: date('rate_date').notNull(),
    rate: numeric('rate', { precision: 18, scale: 8 }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.base, t.quote, t.rateDate] })],
);

// ───────────────────────── Views (criadas por migration SQL) ─────────────────────────

/** Última foto REPORTED de cada conta (migration 0004). `.existing()`: o drizzle-kit não a gera. */
export const currentPositions = pgView('v_current_positions', {
  id: uuid('id').notNull(),
  userId: uuid('user_id').notNull(),
  accountId: uuid('account_id').notNull(),
  assetId: uuid('asset_id').notNull(),
  asOfDate: date('as_of_date').notNull(),
  quantity: qty('quantity'),
  costBasis: money('cost_basis'),
  grossValue: money('gross_value').notNull(),
  taxEstimate: money('tax_estimate').notNull(),
  netValue: money('net_value').notNull(),
  currency: char('currency', { length: 3 }).notNull(),
}).existing();

// ───────────────────────── Read model (publicado para o frontend) ─────────────────────────
// Resultado da consolidação calculada em TypeScript (fonte única das regras), regravado por
// inteiro a cada publicação. O frontend só LÊ estas tabelas (RLS por user_id no Supabase).

export const portfolioSummary = pgTable('portfolio_summary', {
  userId: uuid('user_id').primaryKey().references(() => users.id, { onDelete: 'cascade' }),
  asOfDate: date('as_of_date').notNull(),
  totalGross: money('total_gross').notNull(),
  totalNet: money('total_net').notNull(),
  cash: money('cash').notNull(),
  positionsCount: integer('positions_count').notNull(),
  accountsCount: integer('accounts_count').notNull(),
  pendingCount: integer('pending_count').notNull(),
  warnings: jsonb('warnings').notNull().default([]),
  publishedAt: timestamp('published_at', { withTimezone: true }).notNull().defaultNow(),
});

export const portfolioAccounts = pgTable(
  'portfolio_accounts',
  {
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    accountId: uuid('account_id').notNull().references(() => accounts.id, { onDelete: 'cascade' }),
    label: text('label').notNull(),
    institution: text('institution').notNull(),
    holderType: holderType('holder_type').notNull(),
    asOfDate: date('as_of_date').notNull(),
    grossValue: money('gross_value').notNull(),
    lagDays: integer('lag_days').notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.accountId] })],
);

export const portfolioPositions = pgTable(
  'portfolio_positions',
  {
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    assetId: uuid('asset_id').notNull().references(() => assets.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    ticker: text('ticker'),
    assetType: assetType('asset_type').notNull(),
    accounts: jsonb('accounts').notNull().default([]), // rótulos das contas que detêm o ativo
    holderTypes: jsonb('holder_types').notNull().default([]),
    quantity: qty('quantity'),
    costBasis: money('cost_basis'),
    grossValue: money('gross_value').notNull(),
    netValue: money('net_value').notNull(),
    weightPct: pct('weight_pct').notNull(),
    issuer: text('issuer'),
    indexer: fiIndexer('indexer'),
    rateType: fiRateType('rate_type'),
    rate: numeric('rate', { precision: 10, scale: 4 }),
    maturityDate: date('maturity_date'),
    taxExempt: boolean('tax_exempt'),
    liquidityDays: integer('liquidity_days'),
    assetClassCode: text('asset_class_code'),
    assetClassName: text('asset_class_name'),
    strategyCode: text('strategy_code'),
    strategyName: text('strategy_name'),
    rfIndexerCode: text('rf_indexer_code'),
    rfIndexerName: text('rf_indexer_name'),
    geographyCode: text('geography_code'),
    geographyName: text('geography_name'),
    liquidityCode: text('liquidity_code'),
    liquidityName: text('liquidity_name'),
    currencyCode: text('currency_code'),
    currencyName: text('currency_name'),
  },
  (t) => [primaryKey({ columns: [t.userId, t.assetId] })],
);

/** Uma linha por bucket de cada dimensão; bucket_code '__NAO_CLASSIFICADO__' agrupa o restante. */
export const portfolioAllocations = pgTable(
  'portfolio_allocations',
  {
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    /** TOTAL = PF + PJ consolidados; PF / PJ = cada carteira (base das telas de objetivo). */
    scope: text('scope').notNull().default('TOTAL'),
    dimension: allocationDimension('dimension').notNull(),
    bucketCode: text('bucket_code').notNull(),
    bucketName: text('bucket_name').notNull(),
    grossValue: money('gross_value').notNull(),
    netValue: money('net_value').notNull(),
    weightPctGross: pct('weight_pct_gross').notNull(),
    weightPctNet: pct('weight_pct_net').notNull(),
    assetsCount: integer('assets_count').notNull(),
    sortOrder: integer('sort_order').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.scope, t.dimension, t.bucketCode] }),
    check('portfolio_allocations_scope_ck', sql`${t.scope} in ('TOTAL', 'PF', 'PJ')`),
  ],
);

/**
 * Uma linha por ativo × carteira (PF/PJ): a entrada dos motores de recomendação na Edge
 * Function. Tem tudo o que os motores usam (custo, líquido, prazos, isenção) e a
 * classificação resolvida por dimensão em `buckets` ({ DIM: { id, code, name } }).
 */
export const portfolioHoldings = pgTable(
  'portfolio_holdings',
  {
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    holderType: holderType('holder_type').notNull(),
    assetId: uuid('asset_id').notNull().references(() => assets.id, { onDelete: 'cascade' }),
    asOfDate: date('as_of_date').notNull(),
    name: text('name').notNull(),
    ticker: text('ticker'),
    assetType: assetType('asset_type').notNull(),
    currency: char('currency', { length: 3 }).notNull().default('BRL'),
    quantity: qty('quantity'),
    costBasis: money('cost_basis'),
    grossValue: money('gross_value').notNull(),
    netValue: money('net_value').notNull(),
    liquidityDays: integer('liquidity_days'),
    issueDate: date('issue_date'),
    maturityDate: date('maturity_date'),
    taxExempt: boolean('tax_exempt'),
    buckets: jsonb('buckets').notNull().default({}),
  },
  (t) => [primaryKey({ columns: [t.userId, t.holderType, t.assetId] })],
);

export const portfolioPending = pgTable(
  'portfolio_pending',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    assetId: uuid('asset_id').notNull().references(() => assets.id, { onDelete: 'cascade' }),
    assetLabel: text('asset_label').notNull(),
    grossValue: money('gross_value').notNull(),
    kind: text('kind').notNull(), // PRAZO_RESGATE | CLASSIFICACAO | ISENCAO_IR
    dimension: allocationDimension('dimension'),
    suggestion: text('suggestion'),
    confidence: text('confidence'),
    source: text('source'),
  },
  (t) => [index('portfolio_pending_user_idx').on(t.userId)],
);
