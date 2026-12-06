import {
  type DetectionResult, type ExtractedDocument, type ParsedStatement, type RawPosition,
  type RawTransaction, type StatementParser, normalizeForMatch,
} from '../../../application/ingestion/index.js';
import type { AssetType } from '../../../domain/asset/index.js';
import type { TransactionType } from '../../../domain/transaction/index.js';
import { type Decimal, dec, sum } from '../../../domain/shared/index.js';
import { parseBrDate, parseBrDecimal, parseBrLongDate } from '../shared/br-format.js';

const N = String.raw`-?[\d.]+,\d{2}`;
const PCT = String.raw`(?:-?[\d.]+,\d{2}|-)`; // rentabilidade: número ou "-"

/**
 * Linha da "Posição detalhada": Ativo [Isento] | Saldo anterior | Aplicações | Resgates |
 * Eventos | Saldo bruto | Rent. mês | 12 meses | Desde o início | Part.
 */
const ASSET_ROW = new RegExp(
  String.raw`^(?<name>.+?)(?:\s+(?<tax>Isento|Tributado))?\s+(?<prev>${N})\s+(?<inflow>${N})\s+(?<outflow>${N})\s+` +
    String.raw`(?<events>${N})\s+(?<gross>${N})\s+${PCT}\s+${PCT}\s+${PCT}\s+(?<share>${N})$`,
);
const SUBTOTAL = new RegExp(
  String.raw`^Sub-total (?<section>.+?)\s+(?<prev>${N})\s+(?<inflow>${N})\s+(?<outflow>${N})\s+(?<events>${N})\s+(?<gross>${N})\s`,
);
const GRAND_TOTAL = new RegExp(String.raw`^Total\s+(?<prev>${N})\s+(?<inflow>${N})\s+(?<outflow>${N})\s+(?<events>${N})\s+(?<gross>${N})\s`);
const PATRIMONY_DATE = /Patrim[ôo]nio em (?<date>\d{2}\/\d{2}\/\d{4})/;
const EVENT_ROW = new RegExp(
  String.raw`^Cr[ée]dito Evento B3\s+\*\s*Prov\s*\*\s*(?<event>.+?)\s+(?<qty>\d+)\s+(?<ticker>[A-Za-z]{4}\d{1,2})\s+R\$\s*(?<amount>${N})$`,
);
const LONG_DATE = /^\d{1,2} de [A-Za-zçÇ]+ de \d{4}$/;

/** Estratégias do relatório → tipo de ativo padrão da seção. */
const SECTION_TYPES: Record<string, AssetType | 'BY_TICKER'> = {
  'pos-fixado': 'FIXED_INCOME',
  inflacao: 'FIXED_INCOME',
  prefixado: 'FIXED_INCOME',
  'renda variavel': 'BY_TICKER',
  global: 'BDR',
  'fundos listados': 'FII',
  outros: 'OTHER',
};

const TOLERANCE = dec('0.02');

/**
 * "Relatório Consolidado" mensal do Inter (conta PF): posição por estratégia + créditos de
 * proventos do mês. Não traz quantidade nem custo — só saldo bruto por ativo.
 */
export class InterConsolidatedReportParser implements StatementParser {
  readonly key = 'inter.relatorio-consolidado';
  readonly version = '1.0.0';
  readonly institutionName = 'Banco Inter';

  detect(doc: ExtractedDocument): DetectionResult {
    if (doc.format !== 'text') return { confidence: 0 };
    const text = normalizeForMatch(fixGlyphs(doc.pages.flatMap((p) => p.lines).join('\n')));
    if (!text.includes('relatorio consolidado') || !text.includes('posicao detalhada')) return { confidence: 0 };
    // Layout de plataforma "white label": exige a marca do Inter para não capturar outro banco.
    if (!/banco inter\b/.test(text)) return { confidence: 0, reason: 'relatório consolidado sem marca do Inter' };
    const hits = [/analise da disponibilidade financeira/, /credito evento b3/, /sub-total/].filter((re) => re.test(text)).length;
    return { confidence: 0.7 + 0.1 * hits };
  }

  parse(doc: ExtractedDocument): ParsedStatement {
    if (doc.format !== 'text') throw new Error(`${this.key}: documento não é texto`);
    const warnings: string[] = [];
    const notes: string[] = [];
    const positions: RawPosition[] = [];
    const transactions: RawTransaction[] = [];
    const lines = doc.pages.flatMap((p) => p.lines.map((l) => ({ page: p.number, line: fixGlyphs(l).trim() })));
    const referenceDate = parseBrDate(lines.map((l) => l.line.match(PATRIMONY_DATE)?.groups?.date).find(Boolean));
    if (!referenceDate) warnings.push('Data do patrimônio ("Patrimônio em dd/mm/aaaa") não encontrada');

    let section: string | undefined;
    let sectionStart = 0;
    let inDetail = false;
    let inMovements = false;
    let eventDate: string | undefined;
    let reportedTotal: Decimal | undefined;
    let reportedEvents: Decimal | undefined;
    const inferredEtfs: string[] = [];

    for (const { page, line } of lines) {
      const normalized = normalizeForMatch(line);
      if (normalized.startsWith('posicao detalhada')) inDetail = true;
      if (normalized.startsWith('movimentacoes no mes')) {
        inDetail = false;
        inMovements = true;
      }

      if (inDetail) {
        let m: Record<string, string | undefined> | undefined;
        if (normalized in SECTION_TYPES) {
          section = line;
          sectionStart = positions.length;
        } else if ((m = line.match(SUBTOTAL)?.groups)) {
          const captured = sum(positions.slice(sectionStart).map((p) => dec(p.grossValue)));
          if (captured.minus(brl(m.gross)).abs().gt(TOLERANCE)) {
            warnings.push(`Sub-total ${m.section}: capturado ${captured.toFixed(2)} ≠ informado ${brl(m.gross).toFixed(2)}`);
          }
          sectionStart = positions.length;
        } else if ((m = line.match(GRAND_TOTAL)?.groups)) {
          reportedTotal = brl(m.gross);
          reportedEvents = brl(m.events);
        } else if ((m = line.match(ASSET_ROW)?.groups) && section) {
          positions.push(this.toPosition(m, section, page, line, inferredEtfs));
        } else if (section && /\d,\d{2}\s+\S+\s+\S+\s+\S+\s+[\d.,]+$/.test(line)) {
          warnings.push(`p.${page}: linha de ativo não reconhecida: "${line}"`);
        }
      } else if (inMovements) {
        if (LONG_DATE.test(line)) {
          eventDate = parseBrLongDate(line);
          continue;
        }
        const m = line.match(EVENT_ROW)?.groups;
        if (m && eventDate) {
          transactions.push(this.toTransaction(m, eventDate, page, line));
        } else if (/R\$\s*-?[\d.]+,\d{2}$/.test(line)) {
          warnings.push(`p.${page}: movimentação não reconhecida: "${line}"`);
        }
      }
    }

    // Eventos da posição (coluna "Eventos") = soma dos créditos listados em "Movimentações".
    const eventsSum = sum(transactions.map((t) => dec(t.netAmount)));
    if (reportedEvents && eventsSum.minus(reportedEvents).abs().gt(TOLERANCE)) {
      warnings.push(`Σ proventos das movimentações (${eventsSum.toFixed(2)}) ≠ coluna Eventos (${reportedEvents.toFixed(2)})`);
    }
    if (!reportedTotal) warnings.push('Linha "Total" da posição detalhada não encontrada');
    if (inferredEtfs.length > 0) {
      notes.push(`Ticker final 11 em "Renda Variável" tratado como ETF: ${inferredEtfs.join(', ')}`);
    }
    notes.push('Relatório não informa quantidade nem custo: posições só com saldo bruto');

    return {
      parser: { key: this.key, version: this.version },
      institution: { name: this.institutionName },
      account: {},
      kind: transactions.length > 0 ? 'MIXED' : 'POSITION',
      ...(referenceDate ? { referenceDate } : {}),
      ...(reportedTotal ? { reportedTotal: reportedTotal.toString() } : {}),
      positions,
      transactions,
      warnings,
      notes,
    };
  }

  private toPosition(
    m: Record<string, string | undefined>,
    section: string,
    page: number,
    line: string,
    inferredEtfs: string[],
  ): RawPosition {
    const name = (m.name as string).trim();
    const sectionKey = normalizeForMatch(section);
    const ticker = /^[A-Z]{4}\d{1,2}$/.test(name) ? name : undefined;
    const fixedIncome = SECTION_TYPES[sectionKey] === 'FIXED_INCOME';
    let assetType = SECTION_TYPES[sectionKey] ?? 'OTHER';
    if (assetType === 'BY_TICKER') {
      if (!ticker) assetType = 'FUND'; // "REAL INVESTOR FIA"
      else if (ticker.endsWith('11')) {
        assetType = 'ETF';
        inferredEtfs.push(ticker);
      } else assetType = 'STOCK';
    }
    const base: RawPosition = {
      name,
      assetType,
      sourceCategory: section,
      currency: 'BRL',
      ...(ticker ? { ticker } : {}),
      ...(sectionKey === 'global' ? { exposureCurrency: 'USD' } : {}),
      grossValue: brl(m.gross).toString(),
      // Listados: mercado. RF bancária: curva. Fundos (cota): sem marcação a declarar.
      ...(ticker ? { pricing: { method: 'MTM' as const } } : fixedIncome ? { pricing: { method: 'CURVE' as const } } : {}),
      source: { page, line },
    };
    if (!fixedIncome) return base;

    // "LCA ABC LIQUIDEZ CDI (10/03/2027)": vencimento entre parênteses e indexador no nome; o papel
    // (LCA/LCI) é derivado do nome na normalização. sourceCategory segue sendo a estratégia do
    // relatório ("Pós-fixado"): é a evidência de indexação para títulos sem indexador no nome.
    const maturityDate = parseBrDate(name.match(/\((\d{2}\/\d{2}\/\d{4})\)/)?.[1]);
    const hasCdi = /\b(CDI|DI)\b/.test(name);
    return {
      ...base,
      ...(m.tax === 'Isento' ? { netValue: base.grossValue, taxEstimate: '0' } : {}),
      fixedIncome: {
        ...(hasCdi ? { indexer: 'CDI', rateType: 'PCT_OF_INDEX' } : {}),
        ...(maturityDate ? { maturityDate } : {}),
        ...(m.tax ? { taxExempt: m.tax === 'Isento' } : {}),
      },
    };
  }

  private toTransaction(m: Record<string, string | undefined>, date: string, page: number, line: string): RawTransaction {
    const amount = brl(m.amount).toString();
    return {
      type: eventType(m.event as string),
      tradeDate: date,
      name: (m.ticker as string).toUpperCase(),
      ticker: (m.ticker as string).toUpperCase(),
      quantity: m.qty as string,
      grossAmount: amount,
      fees: '0',
      taxes: '0',
      netAmount: amount,
      currency: 'BRL',
      source: { page, line },
    };
  }
}

function eventType(raw: string): TransactionType {
  const t = normalizeForMatch(raw);
  if (t.startsWith('dividendo')) return 'DIVIDEND';
  if (t.includes('juros') || t.includes('jcp')) return 'JCP';
  if (t.startsWith('amortiza')) return 'AMORTIZATION';
  return 'INCOME'; // "Rendimento" (FII/FI-Infra)
}

/**
 * A fonte do PDF não mapeia alguns glifos para Unicode e o texto sai com U+0000:
 * "(" e ")" em volta de datas, "-" antes de números e a ligadura "fi".
 */
export function fixGlyphs(line: string): string {
  return line
    .replace(/\u0000(\d{2}\/\d{2}\/\d{4})\u0000/g, '($1)')
    .replace(/\u0000(?=\d)/g, '-')
    .replace(/\u0000(?=[a-z])/g, 'fi')
    .replace(/\u0000/g, '');
}

const brl = (raw: string | undefined): Decimal => dec(parseBrDecimal(raw) ?? '0');
