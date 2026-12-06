import {
  type Cell, type DetectionResult, type ExtractedDocument, type ParsedStatement, type RawFixedIncome,
  type RawPosition, type SpreadsheetDocument, type StatementParser, documentFingerprintText, normalizeForMatch,
} from '../../../application/ingestion/index.js';
import type { AssetType } from '../../../domain/asset/index.js';
import { type Decimal, dec, sum } from '../../../domain/shared/index.js';
import { maskAccountRef } from '../generic/GenericLayoutParser.js';
import { parseBrDate, parseRateExpression } from '../shared/br-format.js';
import { HeaderMappedRow, cellDecimal, cellText } from '../shared/spreadsheet.js';

type SectionKind = 'PENSION' | 'FUNDS' | 'STOCKS' | 'FIXED_INCOME' | 'TREASURY' | 'PROVENTOS' | 'UNKNOWN';

/** Títulos das seções da aba "Sua carteira" (normalizados). */
const SECTIONS: Record<string, SectionKind> = {
  'previdencia privada': 'PENSION',
  'fundos de investimentos': 'FUNDS',
  acoes: 'STOCKS',
  'renda fixa': 'FIXED_INCOME',
  'tesouro direto': 'TREASURY',
};
const ASSET_TYPE: Record<Exclude<SectionKind, 'PROVENTOS' | 'UNKNOWN'>, AssetType> = {
  PENSION: 'PENSION',
  FUNDS: 'FUND',
  STOCKS: 'STOCK',
  FIXED_INCOME: 'FIXED_INCOME',
  TREASURY: 'TREASURY',
};

/** "10,3% | Pós-Fixado" — cabeçalho de subcategoria, que também traz os nomes das colunas. */
const SUBSECTION = /^-?[\d.,]+%\s*\|\s*(?<category>.+)$/;
const ACCOUNT_LINE = /Conta:\s*(?<ref>\d+)\s*\|\s*(?<date>\d{2}\/\d{2}\/\d{4})/;
const TOLERANCE = dec('0.02');
const TAX_EXEMPT_PAPERS = new Set(['LCA', 'LCI', 'LIG', 'CRA', 'CRI']);
const FI_NAME = /^(?<paper>CDB|LCA|LCI|LIG|LC|LF|CRA|CRI|DEB)\s+(?<issuer>.+?)(?:\s+-\s+.*)?$/i;

interface Section {
  readonly kind: SectionKind;
  readonly title: string;
  readonly reportedTotal?: Decimal;
  readonly positions: RawPosition[];
}

/**
 * Planilha "Sua carteira" exportada da XP (posição consolidada). Cada seção tem colunas
 * próprias; as linhas são lidas pelo nome do cabeçalho da subcategoria.
 */
export class XpPortfolioSpreadsheetParser implements StatementParser {
  readonly key = 'xp.carteira.xlsx';
  readonly version = '1.0.0';
  readonly institutionName = 'XP Investimentos';

  detect(doc: ExtractedDocument): DetectionResult {
    if (doc.format !== 'spreadsheet') return { confidence: 0 };
    if (!doc.sheets.some((s) => normalizeForMatch(s.name) === 'sua carteira')) return { confidence: 0 };
    const text = documentFingerprintText(doc);
    const hits = [/este e o seu patrimonio/, /total investido/, /saldo disponivel/, /codigo do assessor/, /tesouro direto/]
      .filter((re) => re.test(text)).length;
    return { confidence: hits >= 3 ? 0.6 + 0.08 * hits : 0 };
  }

  parse(doc: ExtractedDocument): ParsedStatement {
    if (doc.format !== 'spreadsheet') throw new Error(`${this.key}: documento não é planilha`);
    const sheet = doc.sheets.find((s) => normalizeForMatch(s.name) === 'sua carteira') as SpreadsheetDocument['sheets'][number];
    const warnings: string[] = [];
    const notes: string[] = [];
    const sections: Section[] = [];
    const summary = this.readSummary(sheet.rows);

    let section: Section | undefined;
    let columns: Map<string, number> | undefined;
    let category: string | undefined;
    let inProventos = false;
    const proventos: { gross: Decimal; net: Decimal }[] = [];

    sheet.rows.forEach((cells, index) => {
      const first = cellText(cells[0]);
      if (!first) return;
      const title = normalizeForMatch(first);
      const nonEmpty = cells.filter((c) => cellText(c) !== undefined).length;

      if (title.startsWith('dividendos, proventos')) {
        inProventos = true;
        section = undefined;
        return;
      }
      // Linha de seção: título na 1ª coluna e total na última (demais vazias).
      if (nonEmpty === 2 && cellDecimal(cells.at(-1)) !== undefined && !SUBSECTION.test(first)) {
        const total = cellDecimal(cells.at(-1));
        const kind: SectionKind = inProventos ? 'PROVENTOS' : (SECTIONS[title] ?? 'UNKNOWN');
        section = { kind, title: first, positions: [], ...(total ? { reportedTotal: dec(total) } : {}) };
        sections.push(section);
        columns = undefined;
        if (kind === 'UNKNOWN') warnings.push(`Seção desconhecida "${first}" (linha ${index + 1}) com total ${total} — não importada`);
        return;
      }
      const sub = first.match(SUBSECTION)?.groups;
      if (sub) {
        category = sub.category?.trim();
        columns = HeaderMappedRow.columnsOf(cells);
        return;
      }
      if (nonEmpty === 1) {
        // Título solto: "Proventos" abre o bloco de proventos; qualquer outro ("Custódia
        // Remunerada"...) encerra o bloco atual, para não herdar colunas/seção alheias.
        if (title !== 'proventos') inProventos = false;
        section = undefined;
        columns = undefined;
        return;
      }
      if (!section || !columns) {
        // Antes da 1ª seção fica o bloco de resumo (lido à parte por readSummary).
        if (sections.length > 0 && nonEmpty >= 3) warnings.push(`Linha ${index + 1} ("${first}") fora de qualquer seção conhecida — ignorada`);
        return;
      }

      const row = new HeaderMappedRow(columns, cells);
      if (section.kind === 'PROVENTOS') {
        const gross = row.decimal('Valor provisionado bruto');
        const net = row.decimal('Valor provisionado líquido');
        if (gross && net) proventos.push({ gross: dec(gross), net: dec(net) });
        return;
      }
      if (section.kind === 'UNKNOWN') return;
      const position = this.toPosition(section.kind, row, first, category, index + 1, warnings, notes);
      if (position) section.positions.push(position);
      else warnings.push(`Linha ${index + 1} ("${first}") em ${section.title}: sem saldo reconhecível`);
    });

    // Conferência por seção: aponta exatamente o bloco que perdeu linhas.
    for (const s of sections) {
      if (s.kind === 'PROVENTOS' || s.kind === 'UNKNOWN' || !s.reportedTotal) continue;
      const captured = sum(s.positions.map((p) => dec(p.grossValue)));
      if (captured.minus(s.reportedTotal).abs().gt(TOLERANCE)) {
        warnings.push(`Seção ${s.title}: capturado ${captured.toFixed(2)} ≠ informado ${s.reportedTotal.toFixed(2)}`);
      }
    }

    const positions = sections.flatMap((s) => s.positions);
    // Proventos provisionados entram no "Total investido" da XP: viram um recebível em caixa.
    if (proventos.length > 0) {
      const gross = sum(proventos.map((p) => p.gross));
      const net = sum(proventos.map((p) => p.net));
      const reported = sections.filter((s) => s.kind === 'PROVENTOS').map((s) => s.reportedTotal);
      if (reported[0] && reported[0].minus(gross).abs().gt(TOLERANCE)) {
        warnings.push(`Proventos: Σ bruto ${gross.toFixed(2)} ≠ informado ${reported[0].toFixed(2)}`);
      }
      positions.push({
        name: 'Proventos provisionados (XP)',
        assetType: 'CASH',
        sourceCategory: 'Proventos',
        currency: 'BRL',
        grossValue: gross.toString(),
        taxEstimate: gross.minus(net).toString(),
        netValue: net.toString(),
      });
      notes.push(`${proventos.length} provento(s) provisionado(s) somados como recebível em caixa (bruto ${gross.toFixed(2)})`);
    }

    const captured = sum(positions.map((p) => dec(p.grossValue)));
    if (summary.invested && captured.minus(summary.invested).abs().gt(TOLERANCE)) {
      warnings.push(`Σ posições (${captured.toFixed(2)}) ≠ "Total investido" (${summary.invested.toFixed(2)})`);
    }
    if (summary.invested && summary.cash && summary.patrimony
      && summary.invested.plus(summary.cash).minus(summary.patrimony).abs().gt(TOLERANCE)) {
      warnings.push('Total investido + saldo disponível ≠ patrimônio');
    }
    if (!summary.referenceDate) warnings.push('Data de posição ("Conta: ... | dd/mm/aaaa") não encontrada');

    return {
      parser: { key: this.key, version: this.version },
      institution: { name: this.institutionName },
      account: summary.accountRef ? { ref: maskAccountRef(summary.accountRef) } : {},
      kind: 'POSITION',
      ...(summary.referenceDate ? { referenceDate: summary.referenceDate } : {}),
      ...(summary.invested ? { reportedTotal: summary.invested.toString() } : {}),
      ...(summary.cash ? { cashBalance: summary.cash.toString() } : {}),
      positions,
      transactions: [],
      warnings,
      notes,
    };
  }

  /** Bloco de resumo: "Conta: N | data" e a dupla de linhas rótulo/valor (patrimônio, total investido, saldo). */
  private readSummary(rows: readonly (readonly Cell[])[]) {
    let accountRef: string | undefined;
    let referenceDate: string | undefined;
    let patrimony: Decimal | undefined;
    let invested: Decimal | undefined;
    let cash: Decimal | undefined;
    for (let i = 0; i < Math.min(rows.length, 10); i++) {
      const row = rows[i] ?? [];
      for (const cell of row) {
        const m = cellText(cell)?.match(ACCOUNT_LINE)?.groups;
        if (m) {
          accountRef = m.ref;
          referenceDate = parseBrDate(m.date);
        }
      }
      const labels = row.map((c) => normalizeForMatch(cellText(c) ?? ''));
      const values = rows[i + 1] ?? [];
      const valueUnder = (pred: (label: string) => boolean) => {
        const col = labels.findIndex(pred);
        const v = col >= 0 ? cellDecimal(values[col]) : undefined;
        return v ? dec(v) : undefined;
      };
      // O rótulo do patrimônio traz o nome do cliente ("Fulano, este é o seu patrimônio") — só o valor é usado.
      patrimony ??= valueUnder((l) => l.endsWith('este e o seu patrimonio'));
      invested ??= valueUnder((l) => l === 'total investido');
      cash ??= valueUnder((l) => l === 'saldo disponivel');
    }
    return { accountRef, referenceDate, patrimony, invested, cash };
  }

  private toPosition(
    kind: Exclude<SectionKind, 'PROVENTOS' | 'UNKNOWN'>,
    row: HeaderMappedRow,
    name: string,
    category: string | undefined,
    line: number,
    warnings: string[],
    notes: string[],
  ): RawPosition | undefined {
    const gross = row.decimal('Saldo') ?? row.decimal('Saldo a mercado');
    if (!gross) return undefined;
    const base = {
      name,
      assetType: ASSET_TYPE[kind],
      ...(category ? { sourceCategory: category } : {}),
      currency: 'BRL',
      grossValue: gross,
      source: { line: `linha ${line}` },
    } satisfies RawPosition;

    switch (kind) {
      case 'PENSION': {
        const applied = row.decimal('Valor aplicado');
        const accrued = row.decimal('Rendimento bruto');
        if (applied && accrued && !dec(applied).plus(accrued).minus(gross).abs().lte(TOLERANCE)) {
          warnings.push(`${name}: aplicado + rendimento ≠ saldo`);
        }
        // IR de previdência depende do regime (progressivo/regressivo): líquido não é estimado aqui.
        return { ...base, ...(applied ? { costBasis: applied } : {}) };
      }
      case 'FUNDS': {
        const applied = row.decimal('Valor aplicado');
        const net = row.decimal('Saldo líquido');
        return {
          ...base,
          ...(applied ? { costBasis: applied } : {}),
          ...(net ? { netValue: net, taxEstimate: dec(gross).minus(net).toString() } : {}),
        };
      }
      case 'STOCKS': {
        const qty = row.decimal('Qtd. total');
        const price = row.decimal('Último preço (R$)');
        const avg = row.decimal('Preço médio'); // "Indefinido" → undefined
        if (qty && price && !dec(qty).times(price).minus(gross).abs().lte(TOLERANCE)) {
          warnings.push(`${name}: quantidade × último preço ≠ saldo`);
        }
        return {
          ...base,
          name: name.toUpperCase(),
          ticker: name.toUpperCase(),
          ...(qty ? { quantity: qty } : {}),
          ...(price ? { unitPrice: price } : {}),
          ...(qty && avg ? { costBasis: dec(qty).times(avg).toDecimalPlaces(2).toString() } : {}),
          pricing: { method: 'MTM' },
        };
      }
      case 'FIXED_INCOME': {
        const applied = row.decimal('Valor aplicado');
        const net = row.decimal('Saldo líquido');
        const ir = row.decimal('IR') ?? '0';
        const iof = row.decimal('IOF') ?? '0';
        const qty = row.decimal('Quantidade');
        const unit = row.decimal('Preço Unitário');
        const rateText = row.text('Rentabilidade a mercado');
        const rate = parseRateExpression(rateText);
        const m = name.match(FI_NAME)?.groups;
        const paper = m?.paper?.toUpperCase();
        if (!rate) warnings.push(`${name}: taxa "${rateText ?? ''}" não interpretada`);
        if (net && !dec(gross).minus(ir).minus(iof).minus(net).abs().lte(TOLERANCE)) {
          warnings.push(`${name}: saldo − IR − IOF ≠ líquido`);
        }
        const issueDate = row.date('Data aplicação');
        const maturityDate = row.date('Data vencimento');
        const fixedIncome: RawFixedIncome = {
          ...(m?.issuer ? { issuer: m.issuer.trim() } : {}),
          ...(rate ? { indexer: rate.indexer, rateType: rate.rateType, rate: rate.rate } : {}),
          ...(issueDate ? { issueDate } : {}),
          ...(maturityDate ? { maturityDate } : {}),
          taxExempt: paper ? TAX_EXEMPT_PAPERS.has(paper) : false,
        };
        return {
          ...base,
          ...(paper ? { sourceCategory: paper } : {}),
          ...(qty ? { quantity: qty } : {}),
          ...(unit ? { unitPrice: unit } : {}),
          ...(applied ? { costBasis: applied } : {}),
          taxEstimate: dec(ir).plus(iof).toString(),
          ...(net ? { netValue: net } : {}),
          fixedIncome,
          pricing: { method: 'MTM' },
        };
      }
      case 'TREASURY': {
        const applied = row.decimal('Valor aplicado');
        const qty = row.decimal('Quantidade');
        const available = row.decimal('Disponível');
        const maturityDate = row.date('Vencimento');
        if (qty && available && !dec(qty).equals(available)) {
          // Informativo: parte do título bloqueada (garantia etc.) — a posição em si está correta.
          notes.push(`${name}: só ${available} de ${qty} disponíveis para venda (parte bloqueada/em garantia)`);
        }
        return {
          ...base,
          sourceCategory: category ?? 'Tesouro Direto',
          ...(qty ? { quantity: qty } : {}),
          ...(applied ? { costBasis: applied } : {}),
          // Tesouro Direto: venda com liquidação em D+0 em horário de mercado; D+1 por segurança.
          liquidityDays: 1,
          fixedIncome: { issuer: 'Tesouro Nacional', ...treasuryTerms(name), ...(maturityDate ? { maturityDate } : {}), taxExempt: false },
          pricing: { method: 'MTM' },
        };
      }
    }
  }
}

/**
 * Indexador pelo código do título. A planilha não traz a taxa contratada, então só o
 * indexador é preenchido (taxa fica para o enriquecimento via preço/taxa do Tesouro).
 */
function treasuryTerms(name: string): Pick<RawFixedIncome, 'indexer' | 'rateType'> {
  const t = normalizeForMatch(name);
  if (/^lft\b|selic/.test(t)) return { indexer: 'SELIC', rateType: 'PCT_OF_INDEX' };
  if (/^ntn-?b|ipca|renda\+|educa\+/.test(t)) return { indexer: 'IPCA', rateType: 'INDEX_PLUS_SPREAD' };
  if (/^ltn\b|^ntn-?f|prefixado/.test(t)) return { indexer: 'PRE', rateType: 'FIXED' };
  return {};
}
