import {
  type DetectionResult, type ExtractedDocument, type ParsedStatement, type RawPosition,
  type StatementParser, documentFingerprintText, normalizeForMatch,
} from '../../../application/ingestion/index.js';
import type { AssetType } from '../../../domain/asset/index.js';
import { type Decimal, dec, sum } from '../../../domain/shared/index.js';
import { maskAccountRef } from '../generic/GenericLayoutParser.js';
import { parseBrDate, parseBrDecimal, parseBrShortDate, parseRateExpression } from '../shared/br-format.js';

const N = String.raw`-?[\d.]+,\d{2}`; // valor monetário
const Q = String.raw`[\d.]+,\d+`; // quantidade/preço (casas variáveis)
const SD = String.raw`\d{2}/\d{2}/\d{2}`; // data curta dd/mm/aa

const TOTAL_PATRIMONY = new RegExp(String.raw`Total do patrim[ôo]nio:\s*BRL\s*(?<value>${N})`);
const UPDATED_AT = /Atualiza[çc][ãa]o:\s*(?<date>\d{2}\/\d{2}\/\d{4})/;
const ACCOUNT = /Conta investimento\s+(?<ref>[*\d]+)/;
const MARKET_ROW = new RegExp(
  String.raw`^(?<market>Renda Fixa|Fundos de Investimento|Internacional|Renda Vari[áa]vel|Conta Corrente)\s+[\d.,]+%\s+BRL\s+(?<value>${N})$`,
);
const INSTITUTION_ROW = new RegExp(String.raw`^(?<name>.+?)\s+[\d.,]+%\s+BRL\s+(?<value>${N})$`);
const SUBTOTAL = new RegExp(String.raw`^Total\s+(?<a>${N})(?:\s+(?<b>${N}))?$`);
const CASH_ROW = new RegExp(String.raw`^\d{2}/\d{2}/\d{4}\s+(?<value>${N})$`);

// Renda fixa: 3 linhas por título — produto (+ início da taxa) / valores / emissor (+ fim da taxa).
const RF_PAPERS = ['LCA', 'LCI', 'LCD', 'LIG', 'CDB', 'LF', 'CRA', 'CRI', 'Debênture', 'Debenture', 'CPR'];
const RF_PRODUCT = new RegExp(String.raw`^(?<paper>${RF_PAPERS.join('|')})(?:\s+(?<rate>.+))?$`);
const RF_VALUES = new RegExp(
  String.raw`^(?<maturity>${SD})\s+(?:(?<rate>.+?)\s+)?(?<qty>${Q})\s+(?<price>${Q})\s+(?<net>${N})\s+(?<gross>${N})\s+(?<updated>${SD})$`,
);
const RF_ISSUER = /^(?<issuer>.+?)(?:\s+(?<rate>-?[\d.,]+\s*%))?$/;
const TAX_EXEMPT_PAPERS = new Set(['LCA', 'LCI', 'LIG', 'CRA', 'CRI', 'CPR']);

// Internacional: nome em várias linhas; termina no ISIN (fundos) ou em "TICKER | BOLSA" (ETFs).
const INTL_VALUES = new RegExp(
  String.raw`^(?<prefix>.*?)\s*(?<qty>${Q})\s+(?<price>${Q})\s+(?<avg>${Q})\s+(?<cost>${N})\s+(?<balance>${N})\s+(?<updated>${SD})$`,
);
const ISIN = /^(?<isin>[A-Z]{2}[A-Z0-9]{9}\d)$/;
const LISTING = /^(?<ticker>[A-Z][A-Z0-9.]{0,9})\s*\|\s*(?<exchange>.+)$/;
const INTL_HEADER = /^(?:Nome|Ativo)$|^Quantidade\s|^Exchange\s|^Ativo\s+Pre[çc]o\s/;

const FUND_ROW = new RegExp(
  String.raw`^(?<name>.+?)\s+D\+(?<days>\d+)\s+(?<price>${Q})\s+(?<qty>${Q})\s+(?<gross>${N})\s+(?<updated>${SD})$`,
);
const EQUITY_ROW = new RegExp(String.raw`^(?<ticker>[A-Z]{4}\d{1,2})\s+(?<qty>${Q})\s+(?<price>${Q})\s+(?<gross>${N})\s+(?<updated>${SD})$`);

const TOLERANCE = dec('0.02');
type Market = 'Renda Fixa' | 'Fundos de Investimento' | 'Internacional' | 'Renda Variável' | 'Conta Corrente';
const MARKETS: readonly Market[] = ['Renda Fixa', 'Fundos de Investimento', 'Internacional', 'Renda Variável', 'Conta Corrente'];

interface Tagged {
  readonly market: Market;
  readonly position: RawPosition;
}

/**
 * "Relatório de Investimentos — Visão 360°" do BTG Pactual. Os valores já vêm em BRL
 * (inclusive os internacionais, convertidos pela PTAX indicada no relatório).
 */
export class BtgVisao360Parser implements StatementParser {
  readonly key = 'btg.visao-360';
  readonly version = '1.0.0';
  readonly institutionName = 'BTG Pactual';

  detect(doc: ExtractedDocument): DetectionResult {
    if (doc.format !== 'text') return { confidence: 0 };
    const text = documentFingerprintText(doc);
    if (!text.includes('visao 360') || !text.includes('btg')) return { confidence: 0 };
    const hits = [/relatorio de investimentos/, /carteira de investimentos/, /total do patrimonio/].filter((re) => re.test(text)).length;
    return { confidence: 0.7 + 0.1 * hits };
  }

  parse(doc: ExtractedDocument): ParsedStatement {
    if (doc.format !== 'text') throw new Error(`${this.key}: documento não é texto`);
    const warnings: string[] = [];
    const notes: string[] = [];
    const items: Tagged[] = [];
    const reportedByMarket = new Map<Market, Decimal>();
    const cash: Decimal[] = [];
    const fullText = doc.pages.flatMap((p) => p.lines).join('\n');

    for (const page of doc.pages) {
      const lines = page.lines.map((l) => l.trim()).filter(Boolean);
      if (lines[0] === 'Instituições' || lines[0] === 'Instituicoes') this.checkInstitutions(lines, warnings);
      if (lines[0] === 'Distribuição por mercado' || lines[0] === 'Distribuicao por mercado') {
        for (const line of lines) {
          const m = line.match(MARKET_ROW)?.groups;
          if (m) reportedByMarket.set(canonicalMarket(m.market as string), brl(m.value));
        }
      }
      if (lines[0] !== 'Carteira de Investimentos') continue;
      const market = canonicalMarket(lines[1] ?? '');
      if (!MARKETS.includes(market)) {
        warnings.push(`p.${page.number}: mercado desconhecido "${lines[1]}" — página ignorada`);
        continue;
      }
      this.parsePortfolioPage(lines, market, page.number, items, cash, warnings);
    }

    // Reconciliação por mercado contra a tabela "Distribuição por mercado".
    for (const [market, reported] of reportedByMarket) {
      const captured = market === 'Conta Corrente' ? sum(cash) : sum(items.filter((i) => i.market === market).map((i) => dec(i.position.grossValue)));
      if (captured.minus(reported).abs().gt(TOLERANCE)) {
        warnings.push(`Mercado ${market}: capturado ${captured.toFixed(2)} ≠ informado ${reported.toFixed(2)}`);
      }
    }
    if (reportedByMarket.size === 0) warnings.push('Tabela "Distribuição por mercado" não encontrada — sem reconciliação por mercado');

    const patrimony = fullText.match(TOTAL_PATRIMONY)?.groups?.value;
    const cashTotal = sum(cash);
    const referenceDate = parseBrDate(fullText.match(UPDATED_AT)?.groups?.date);
    const accountRef = fullText.match(ACCOUNT)?.groups?.ref;
    if (!referenceDate) warnings.push('Data de atualização não encontrada');
    const fx = fullText.match(/taxa de c[âa]mbio do dia (\d{2}\/\d{2}\/\d{4}), de R\$ ([\d.,]+) por d[óo]lar/);
    if (items.some((i) => i.market === 'Internacional') && fx) {
      notes.push(`Ativos internacionais já convertidos para BRL pelo câmbio de ${fx[1]} (R$ ${fx[2]}/USD)`);
    }
    const undecidedDebentures = items.filter((i) => i.position.sourceCategory === 'DEB' && i.position.fixedIncome?.taxExempt === undefined);
    if (undecidedDebentures.length > 0) {
      notes.push(`${undecidedDebentures.length} debênture(s) sem informação de isenção (incentivada?) — definir na revisão`);
    }

    return {
      parser: { key: this.key, version: this.version },
      institution: { name: this.institutionName },
      account: accountRef ? { ref: maskAccountRef(accountRef) } : {},
      kind: 'POSITION',
      ...(referenceDate ? { referenceDate } : {}),
      // Total do patrimônio inclui conta corrente, que não é posição.
      ...(patrimony ? { reportedTotal: brl(patrimony).minus(cashTotal).toString() } : {}),
      ...(cash.length > 0 ? { cashBalance: cashTotal.toString() } : {}),
      positions: items.map((i) => i.position),
      transactions: [],
      warnings,
      notes,
    };
  }

  private parsePortfolioPage(lines: readonly string[], market: Market, page: number, items: Tagged[], cash: Decimal[], warnings: string[]) {
    let subsection = '';
    let rfProduct: { paper: string; rate?: string } | undefined;
    let fragments: string[] = [];
    let intlPending: { values: Record<string, string | undefined>; before: string[]; after: string[] } | undefined;
    const push = (position: RawPosition) => items.push({ market, position: { ...position, source: { page, line: position.source?.line ?? '' } } });
    let subsectionStart = items.length;

    // Linhas 0–3: título, mercado, "Atualização", instituição.
    for (let i = 4; i < lines.length; i++) {
      const line = lines[i] as string;
      let m: Record<string, string | undefined> | undefined;

      if ((m = line.match(SUBTOTAL)?.groups)) {
        // Total do bloco: na RF o 2º número é o bruto; nos demais há um só.
        const reported = brl(m.b ?? m.a);
        const captured = sum(items.slice(subsectionStart).map((t) => dec(t.position.grossValue)));
        if (captured.minus(reported).abs().gt(TOLERANCE)) {
          warnings.push(`p.${page} ${market}/${subsection}: capturado ${captured.toFixed(2)} ≠ total ${reported.toFixed(2)}`);
        }
        subsectionStart = items.length;
        fragments = [];
        continue;
      }
      if ((m = line.match(CASH_ROW)?.groups) && /conta corrente/i.test(subsection)) {
        cash.push(brl(m.value));
        continue;
      }

      switch (market) {
        case 'Renda Fixa': {
          if ((m = line.match(RF_VALUES)?.groups)) {
            if (!rfProduct) warnings.push(`p.${page}: valores de RF sem linha de produto: "${line}"`);
            const issuerLine = lines[i + 1] && !SUBTOTAL.test(lines[i + 1] as string) ? (lines[++i] as string) : undefined;
            const issuer = issuerLine?.match(RF_ISSUER)?.groups;
            if (!issuer) warnings.push(`p.${page}: título de RF sem emissor: "${line}"`);
            const rateText = [rfProduct?.rate, m.rate, issuer?.rate].filter(Boolean).join(' ');
            push(this.toFixedIncome(rfProduct?.paper ?? subsection, issuer?.issuer?.trim() ?? 'Emissor não identificado', rateText, m, `${line} | ${issuerLine ?? ''}`, warnings));
            rfProduct = undefined;
          } else if ((m = line.match(RF_PRODUCT)?.groups)) {
            rfProduct = { paper: m.paper as string, ...(m.rate ? { rate: m.rate } : {}) };
            if (!m.rate) subsection = m.paper as string; // cabeçalho do bloco (ou produto sem taxa)
          }
          break;
        }
        case 'Internacional': {
          if (/^(MUTUAL FUND|ETF|Conta Corrente de Investimentos)$/i.test(line)) {
            subsection = line;
            fragments = [];
            continue;
          }
          if (INTL_HEADER.test(line)) continue;
          if ((m = line.match(INTL_VALUES)?.groups)) {
            intlPending = { values: m, before: [...fragments, ...(m.prefix ? [m.prefix] : [])], after: [] };
            fragments = [];
            continue;
          }
          const isin = line.match(ISIN)?.groups?.isin;
          const listing = line.match(LISTING)?.groups;
          if (intlPending && (isin || listing)) {
            push(this.toInternational(subsection, intlPending, isin, listing, line));
            intlPending = undefined;
          } else if (intlPending) {
            intlPending.after.push(line); // continuação do nome após a linha de valores
          } else {
            fragments.push(line);
          }
          break;
        }
        case 'Fundos de Investimento': {
          if ((m = line.match(FUND_ROW)?.groups)) push(this.toFund(m, line));
          else if (/D\+\d+/.test(line)) warnings.push(`p.${page}: linha de fundo não reconhecida: "${line}"`);
          break;
        }
        case 'Renda Variável': {
          if (/^(Fundos Imobili[áa]rios|A[çc][õo]es|ETF|BDR)s?$/i.test(line)) subsection = line;
          else if ((m = line.match(EQUITY_ROW)?.groups)) push(this.toEquity(m, subsection, line));
          break;
        }
        case 'Conta Corrente':
          if (/conta corrente/i.test(line)) subsection = line;
          break;
      }
    }
    if (intlPending) warnings.push(`p.${page}: ativo internacional sem ISIN/ticker de fechamento`);
  }

  private toFixedIncome(
    rawPaper: string,
    issuer: string,
    rateText: string,
    m: Record<string, string | undefined>,
    line: string,
    warnings: string[],
  ): RawPosition {
    const paper = normalizeForMatch(rawPaper).startsWith('debenture') ? 'DEB' : rawPaper.toUpperCase();
    const maturityDate = parseBrShortDate(m.maturity);
    const rate = parseRateExpression(rateText);
    if (!rate) warnings.push(`${paper} ${issuer}: taxa "${rateText}" não interpretada`);
    const gross = brl(m.gross);
    const net = brl(m.net);
    const label = rate
      ? rate.rateType === 'FIXED' ? `Pré ${fmtPct(rate.rate)}%` : rate.rateType === 'PCT_OF_INDEX' ? `${fmtPct(rate.rate)}% ${rate.indexer}` : `${rate.indexer} + ${fmtPct(rate.rate)}%`
      : rateText;
    return {
      name: `${paper} ${issuer} · ${label} · venc. ${maturityDate ? brDate(maturityDate) : m.maturity}`,
      assetType: 'FIXED_INCOME',
      sourceCategory: paper,
      currency: 'BRL',
      quantity: dec(parseBrDecimal(m.qty) ?? '0').toString(),
      unitPrice: dec(parseBrDecimal(m.price) ?? '0').toString(),
      grossValue: gross.toString(),
      netValue: net.toString(),
      taxEstimate: gross.minus(net).toString(),
      fixedIncome: {
        issuer,
        ...(rate ? { indexer: rate.indexer, rateType: rate.rateType, rate: rate.rate } : {}),
        ...(maturityDate ? { maturityDate } : {}),
        // Debênture: isenção depende de ser incentivada (Lei 12.431) — o relatório não diz.
        ...(paper === 'DEB' ? {} : { taxExempt: TAX_EXEMPT_PAPERS.has(paper) }),
      },
      pricing: { method: 'MTM' },
      source: { line },
    };
  }

  private toInternational(
    subsection: string,
    pending: { values: Record<string, string | undefined>; before: string[]; after: string[] },
    isin: string | undefined,
    listing: Record<string, string | undefined> | undefined,
    closingLine: string,
  ): RawPosition {
    const v = pending.values;
    const isEtf = /^ETF$/i.test(subsection) || Boolean(listing);
    const name = [...pending.before, ...pending.after].join(' ').replace(/\s+/g, ' ').trim();
    const qty = dec(parseBrDecimal(v.qty) ?? '0');
    const balance = brl(v.balance);
    const type: AssetType = isEtf ? 'ETF' : 'FUND';
    return {
      name: name || (listing?.ticker ?? isin ?? 'Ativo internacional'),
      assetType: type,
      sourceCategory: isEtf ? 'ETF Internacional' : 'Mutual Fund',
      ...(isin ? { isin } : {}),
      ...(listing?.ticker ? { ticker: listing.ticker } : {}),
      currency: 'BRL',
      exposureCurrency: 'USD',
      quantity: qty.toString(),
      unitPrice: dec(parseBrDecimal(v.price) ?? '0').toString(),
      costBasis: brl(v.cost).toString(),
      grossValue: balance.toString(),
      pricing: { method: 'MTM' },
      source: { line: `${name} | ${closingLine}` },
    };
  }

  private toFund(m: Record<string, string | undefined>, line: string): RawPosition {
    const qty = dec(parseBrDecimal(m.qty) ?? '0');
    const gross = brl(m.gross);
    return {
      name: (m.name as string).trim(),
      assetType: 'FUND',
      sourceCategory: 'Fundos de Investimento',
      liquidityDays: Number(m.days),
      currency: 'BRL',
      quantity: qty.toString(),
      // O relatório arredonda a cota em 2 casas; derivamos a cota exata do saldo.
      unitPrice: qty.isZero() ? dec(parseBrDecimal(m.price) ?? '0').toString() : gross.dividedBy(qty).toDecimalPlaces(8).toString(),
      grossValue: gross.toString(),
      source: { line },
    };
  }

  private toEquity(m: Record<string, string | undefined>, subsection: string, line: string): RawPosition {
    const fii = /imobili/i.test(subsection);
    return {
      name: m.ticker as string,
      ticker: m.ticker as string,
      // Classificação da própria corretora; ETFs listados em "Ações" são corrigidos na classificação.
      assetType: fii ? 'FII' : 'STOCK',
      sourceCategory: subsection || 'Renda Variável',
      currency: 'BRL',
      quantity: dec(parseBrDecimal(m.qty) ?? '0').toString(),
      unitPrice: dec(parseBrDecimal(m.price) ?? '0').toString(),
      grossValue: brl(m.gross).toString(),
      pricing: { method: 'MTM' },
      source: { line },
    };
  }

  /**
   * O Visão 360° pode agregar outras instituições via Open Finance. Se aparecer alguma
   * fora do grupo BTG, a importação seria contada em dobro com o extrato da própria instituição.
   */
  private checkInstitutions(lines: readonly string[], warnings: string[]) {
    const start = lines.findIndex((l) => /^Institui[çc][ãa]o\s+Percentual/.test(l));
    if (start < 0) return;
    for (const line of lines.slice(start + 1)) {
      if (/^Total\b/.test(line)) break;
      const m = line.match(INSTITUTION_ROW)?.groups;
      if (m && !/^BTG\b/i.test(m.name as string) && brl(m.value).gt(0)) {
        warnings.push(`Instituição "${m.name}" (via Open Finance) no relatório: risco de contar em dobro com o extrato próprio dela`);
      }
    }
  }
}

const brl = (raw: string | undefined): Decimal => dec(parseBrDecimal(raw) ?? '0');
const brDate = (iso: string) => iso.split('-').reverse().join('/');
const fmtPct = (rate: string) => rate.replace('.', ',');

function canonicalMarket(raw: string): Market {
  const t = normalizeForMatch(raw);
  return (MARKETS.find((m) => normalizeForMatch(m) === t) ?? raw) as Market;
}
