import {
  type Cell, type DetectionResult, type ExtractedDocument, type ParsedStatement, type RawPosition,
  type StatementParser, normalizeForMatch,
} from '../../../application/ingestion/index.js';
import type { AssetType } from '../../../domain/asset/index.js';
import type { HolderType } from '../../../domain/portfolio/index.js';
import { type Decimal, dec, sum } from '../../../domain/shared/index.js';
import { parseRateExpression } from '../shared/br-format.js';
import { HeaderMappedRow, cellText } from '../shared/spreadsheet.js';

/**
 * Colunas do modelo de entrada manual (templates/posicoes-manuais.csv). Cabeçalhos são
 * comparados normalizados (sem acento/caixa), então "Instituição" e "instituicao" valem.
 */
export const MANUAL_COLUMNS = [
  'instituicao', 'data_posicao', 'titular', 'tipo', 'nome', 'ticker', 'quantidade', 'preco_unitario',
  'valor_bruto', 'custo', 'rendimento_bruto', 'ir_iof', 'valor_liquido', 'liquidez_dias',
  'moeda_exposicao', 'emissor', 'taxa', 'vencimento', 'observacao',
] as const;
const REQUIRED = ['instituicao', 'data_posicao', 'tipo', 'nome'] as const;

/** Rótulos aceitos na coluna "tipo" → AssetType. "CAIXA" vira saldo em conta, não posição. */
const TYPE_ALIASES: Record<string, AssetType> = {
  acao: 'STOCK', acoes: 'STOCK', stock: 'STOCK',
  fii: 'FII', etf: 'ETF', bdr: 'BDR',
  tesouro: 'TREASURY', 'tesouro direto': 'TREASURY', treasury: 'TREASURY',
  'renda fixa': 'FIXED_INCOME', renda_fixa: 'FIXED_INCOME', rf: 'FIXED_INCOME', fixed_income: 'FIXED_INCOME',
  cdb: 'FIXED_INCOME', lci: 'FIXED_INCOME', lca: 'FIXED_INCOME', cra: 'FIXED_INCOME', cri: 'FIXED_INCOME', debenture: 'FIXED_INCOME',
  fundo: 'FUND', fund: 'FUND',
  previdencia: 'PENSION', pension: 'PENSION',
  cripto: 'CRYPTO', crypto: 'CRYPTO', criptomoeda: 'CRYPTO',
  caixa: 'CASH', cash: 'CASH', saldo: 'CASH',
  outro: 'OTHER', other: 'OTHER',
};
const TAX_EXEMPT_PAPERS = new Set(['lci', 'lca', 'cra', 'cri']);
const TOLERANCE = dec('0.02');

/**
 * Posições digitadas pelo usuário (CSV ou XLSX no modelo). Para extratos simples, como
 * telas de app (C6, corretoras de cripto), em que OCR seria mais frágil que digitar.
 * Passa pelo mesmo fluxo de validação, revisão e idempotência dos extratos.
 */
export class ManualPositionsParser implements StatementParser {
  readonly key = 'manual.posicoes';
  readonly version = '1.0.0';
  readonly institutionName = 'Entrada manual';

  detect(doc: ExtractedDocument): DetectionResult {
    if (doc.format !== 'spreadsheet') return { confidence: 0 };
    return findHeader(doc) ? { confidence: 1 } : { confidence: 0 };
  }

  parse(doc: ExtractedDocument): ParsedStatement {
    if (doc.format !== 'spreadsheet') throw new Error(`${this.key}: documento não é planilha`);
    const found = findHeader(doc);
    if (!found) throw new Error(`${this.key}: cabeçalho do modelo não encontrado (colunas: ${REQUIRED.join(', ')})`);
    const { rows, headerIndex } = found;
    const columns = new Map(
      [...HeaderMappedRow.columnsOf(rows[headerIndex] as Cell[])].map(([label, i]) => [label.replace(/\s+/g, '_'), i]),
    );
    const warnings: string[] = [];
    const notes: string[] = [];
    const positions: RawPosition[] = [];
    const cash: Decimal[] = [];
    const institutions = new Set<string>();
    const dates = new Set<string>();
    const holders = new Set<HolderType>();

    rows.slice(headerIndex + 1).forEach((cells, offset) => {
      const lineNo = headerIndex + offset + 2;
      const first = cellText(cells[0]);
      if (cells.every((c) => cellText(c) === undefined) || first?.startsWith('#')) return; // vazia ou comentário
      const row = new HeaderMappedRow(columns, cells);
      const label = `Linha ${lineNo}`;

      const institution = row.text('instituicao');
      if (institution) institutions.add(institution);
      else warnings.push(`${label}: "instituicao" não preenchida`);
      const date = row.date('data_posicao');
      if (date) dates.add(date);
      else warnings.push(`${label}: "data_posicao" ausente ou inválida (use dd/mm/aaaa)`);
      const holder = row.text('titular')?.toUpperCase();
      if (holder === 'PF' || holder === 'PJ') holders.add(holder);
      else if (holder) warnings.push(`${label}: titular "${holder}" inválido (PF ou PJ)`);

      const rawType = row.text('tipo') ?? '';
      const assetType = TYPE_ALIASES[normalizeForMatch(rawType)];
      const name = row.text('nome');
      if (!assetType) {
        warnings.push(`${label}: tipo "${rawType}" desconhecido (use: ${[...new Set(Object.values(TYPE_ALIASES))].join(', ')})`);
        return;
      }
      if (!name) {
        warnings.push(`${label}: "nome" não preenchido`);
        return;
      }

      const qty = row.decimal('quantidade');
      const price = row.decimal('preco_unitario');
      let gross = row.decimal('valor_bruto');
      if (!gross && qty && price) {
        gross = dec(qty).times(price).toDecimalPlaces(2).toString();
        notes.push(`${label} (${name}): valor bruto calculado = quantidade × preço`);
      }
      if (!gross) {
        warnings.push(`${label} (${name}): informe "valor_bruto" ou "quantidade" + "preco_unitario"`);
        return;
      }
      if (qty && price && row.decimal('valor_bruto') && !dec(qty).times(price).minus(gross).abs().lte(dec(gross).abs().times('0.01').plus(TOLERANCE))) {
        warnings.push(`${label} (${name}): quantidade × preço difere do valor bruto em mais de 1%`);
      }
      if (assetType === 'CASH') {
        cash.push(dec(gross));
        return;
      }

      const accrued = row.decimal('rendimento_bruto');
      const costBasis = row.decimal('custo') ?? (accrued ? dec(gross).minus(accrued).toString() : undefined);
      const taxes = row.decimal('ir_iof');
      const net = row.decimal('valor_liquido') ?? (taxes ? dec(gross).minus(taxes).toString() : undefined);
      const liquidity = row.decimal('liquidez_dias');
      const exposure = row.text('moeda_exposicao')?.toUpperCase();
      const rateText = row.text('taxa');
      const rate = parseRateExpression(rateText);
      if (rateText && !rate) warnings.push(`${label} (${name}): taxa "${rateText}" não interpretada`);
      const maturityDate = row.date('vencimento');
      const issuer = row.text('emissor');
      const isFixedIncome = assetType === 'FIXED_INCOME' || assetType === 'TREASURY';

      positions.push({
        name,
        assetType,
        sourceCategory: rawType,
        currency: 'BRL',
        ...(row.text('ticker') ? { ticker: row.text('ticker')?.toUpperCase() } : {}),
        ...(exposure && exposure !== 'BRL' ? { exposureCurrency: exposure } : {}),
        ...(liquidity ? { liquidityDays: Number(liquidity) } : {}),
        ...(qty ? { quantity: qty } : {}),
        ...(price ? { unitPrice: price } : {}),
        ...(costBasis ? { costBasis } : {}),
        grossValue: gross,
        ...(taxes ? { taxEstimate: taxes } : {}),
        ...(net ? { netValue: net } : {}),
        ...(isFixedIncome
          ? {
              fixedIncome: {
                ...(issuer ? { issuer } : {}),
                ...(rate ? { indexer: rate.indexer, rateType: rate.rateType, rate: rate.rate } : {}),
                ...(maturityDate ? { maturityDate } : {}),
                ...(TAX_EXEMPT_PAPERS.has(normalizeForMatch(rawType)) ? { taxExempt: true } : {}),
              },
            }
          : {}),
        source: { line: `linha ${lineNo}` },
      } as RawPosition);
    });

    // Contrato: um arquivo = uma instituição/conta numa data.
    if (institutions.size > 1) warnings.push(`Mais de uma instituição no arquivo (${[...institutions].join(', ')}): use um arquivo por instituição`);
    if (dates.size > 1) warnings.push(`Mais de uma data de posição no arquivo (${[...dates].join(', ')})`);
    if (holders.size > 1) warnings.push('Titulares PF e PJ misturados no mesmo arquivo');
    if (positions.length === 0 && cash.length === 0) warnings.push('Nenhuma posição preenchida');
    notes.push('Posições digitadas manualmente: confira os valores com o app/extrato de origem');

    const referenceDate = [...dates][0];
    return {
      parser: { key: this.key, version: this.version },
      institution: { name: [...institutions][0] ?? 'Instituição não informada' },
      account: holders.size === 1 ? { holderType: [...holders][0] as HolderType } : {},
      kind: 'POSITION',
      ...(referenceDate ? { referenceDate } : {}),
      ...(cash.length > 0 ? { cashBalance: sum(cash).toString() } : {}),
      positions,
      transactions: [],
      warnings,
      notes,
    };
  }
}

function findHeader(doc: ExtractedDocument & { format: 'spreadsheet' }): { rows: readonly (readonly Cell[])[]; headerIndex: number } | undefined {
  for (const sheet of doc.sheets) {
    const headerIndex = sheet.rows.findIndex((row) => {
      const labels = new Set(row.map((c) => normalizeForMatch(cellText(c) ?? '').replace(/\s+/g, '_')));
      return REQUIRED.every((r) => labels.has(r)) && (labels.has('valor_bruto') || labels.has('quantidade'));
    });
    if (headerIndex >= 0) return { rows: sheet.rows, headerIndex };
  }
  return undefined;
}
