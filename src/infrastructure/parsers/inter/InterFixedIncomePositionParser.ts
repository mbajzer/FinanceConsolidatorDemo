import {
  type DetectionResult, type ExtractedDocument, type ParsedStatement, type RawPosition,
  type StatementParser, documentFingerprintText, normalizeForMatch,
} from '../../../application/ingestion/index.js';
import type { HolderType } from '../../../domain/portfolio/index.js';
import { type Decimal, dec, sum } from '../../../domain/shared/index.js';
import { maskAccountRef } from '../generic/GenericLayoutParser.js';
import { parseBrDate, parseBrDecimal, parseRateExpression } from '../shared/br-format.js';

const MONEY = String.raw`R\$\s*-?[\d.]+,\d{2}`;
const DATE = String.raw`\d{2}/\d{2}/\d{4}`;

/**
 * Uma nota (aplicação). Colunas do extrato, na ordem:
 * Nota | Data Início | Vencimento | Valor Aplicação | Tipo | Taxa | Rendimento | Retirada |
 * Desconto | Bruto | Previsão Desconto (IR/IOF) | Líquido | Alíquota IR/IOF
 * Usa \s+ (e não 2+ espaços) porque datas e valores já delimitam as colunas sem ambiguidade.
 */
const NOTE_ROW = new RegExp(
  [
    String.raw`^(?<note>\d{5,})`,
    `(?<issueDate>${DATE})`,
    `(?<maturityDate>${DATE})`,
    `(?<applied>${MONEY})`,
    String.raw`(?<type>[A-Z]{2,5})`,
    String.raw`(?<rate>.+?)`,
    `(?<yield>${MONEY})`,
    `(?<withdrawn>${MONEY})`,
    `(?<discount>${MONEY})`,
    `(?<gross>${MONEY})`,
    `(?<tax>${MONEY})`,
    String.raw`(?<net>${MONEY})(?:\s+(?<taxRate>[\d.,]+\s*%))?$`,
  ].join(String.raw`\s+`),
);

const PRODUCT_TOTALS = new RegExp(
  String.raw`Valor Bruto Total:\s*(?<gross>${MONEY}).*?Valor L[íi]quido Total:\s*(?<net>${MONEY})` +
    String.raw`.*?Valor Aplicado Total:\s*(?<applied>${MONEY})`,
);
const REFERENCE_DATE = new RegExp(String.raw`Posi[çc][ãa]o em:\s*(?<date>${DATE})`);
const ACCOUNT = /Conta:\s*(?<ref>[\d-]+)/;

/** Produtos isentos de IR para pessoa física. */
const TAX_EXEMPT_TYPES = new Set(['LCI', 'LCA', 'LIG', 'CRI', 'CRA']);

const ISSUER = 'Banco Inter';

/**
 * "Extrato de Posição de Renda Fixa" do Banco Inter (layout usado em contas PJ).
 * Cada linha é uma nota com datas e taxa próprias, então vira um instrumento distinto
 * (externalRef = nº da nota). O produto ("CDB LIQUIDEZ DIARIA PJ") é o cabeçalho do bloco.
 */
export class InterFixedIncomePositionParser implements StatementParser {
  readonly key = 'inter.renda-fixa.posicao';
  readonly version = '1.0.0';
  readonly institutionName = ISSUER;

  detect(doc: ExtractedDocument): DetectionResult {
    if (doc.format !== 'text') return { confidence: 0 };
    const text = documentFingerprintText(doc);
    if (!text.includes('extrato de posicao de renda fixa')) return { confidence: 0 };
    const interMarkers = [/inter\.co\b/, /bancointer/, /barbacena, 1219/].filter((re) => re.test(text)).length;
    if (interMarkers === 0) return { confidence: 0, reason: 'extrato de RF sem marcas do Inter' };
    return { confidence: Math.min(1, 0.7 + 0.15 * interMarkers) };
  }

  parse(doc: ExtractedDocument): ParsedStatement {
    if (doc.format !== 'text') throw new Error(`${this.key}: documento não é texto`);
    const warnings: string[] = [];
    const positions: RawPosition[] = [];
    const productGrossTotals: Decimal[] = [];
    const fullText = doc.pages.flatMap((p) => p.lines).join('\n');

    let product: string | undefined;
    let previousLine = '';
    for (const page of doc.pages) {
      for (const raw of page.lines) {
        const line = raw.trim();
        const totals = line.match(PRODUCT_TOTALS)?.groups;
        if (totals) {
          // O nome do produto é a linha imediatamente anterior aos totais do bloco.
          product = previousLine;
          const gross = parseBrDecimal(totals.gross);
          if (gross) productGrossTotals.push(dec(gross));
        } else {
          const row = line.match(NOTE_ROW)?.groups;
          if (row) {
            const position = this.toPosition(row, product, page.number, line, warnings);
            if (position) positions.push(position);
          } else if (/^\d{5,}\s+\d{2}\/\d{2}\/\d{4}/.test(line)) {
            // Parece uma nota, mas não casou com o layout: nunca descartar em silêncio.
            warnings.push(`p.${page.number}: linha de nota não reconhecida: "${line}"`);
          }
        }
        previousLine = line;
      }
    }

    const referenceDate = parseBrDate(fullText.match(REFERENCE_DATE)?.groups?.date);
    if (!referenceDate) warnings.push('Data de posição ("Posição em") não encontrada');
    const accountRef = fullText.match(ACCOUNT)?.groups?.ref;
    if (productGrossTotals.length === 0) warnings.push('Nenhum bloco de produto ("Valor Bruto Total") encontrado');

    return {
      parser: { key: this.key, version: this.version },
      institution: { name: ISSUER },
      account: {
        ...(accountRef ? { ref: maskAccountRef(accountRef) } : {}),
        ...inferHolderType(positions),
      },
      kind: 'POSITION',
      ...(referenceDate ? { referenceDate } : {}),
      ...(productGrossTotals.length > 0 ? { reportedTotal: sum(productGrossTotals).toString() } : {}),
      positions,
      transactions: [],
      warnings,
      notes: [],
    };
  }

  private toPosition(
    g: Record<string, string | undefined>,
    product: string | undefined,
    page: number,
    line: string,
    warnings: string[],
  ): RawPosition | undefined {
    const note = g.note as string;
    const type = (g.type as string).toUpperCase();
    const rateText = (g.rate as string).trim();
    const amount = (key: string) => dec(parseBrDecimal(g[key]) ?? '0');
    const applied = amount('applied');
    const accrued = amount('yield');
    const withdrawn = amount('withdrawn');
    const discount = amount('discount');
    const gross = amount('gross');
    const tax = amount('tax');
    const net = amount('net');
    const issueDate = parseBrDate(g.issueDate);
    const maturityDate = parseBrDate(g.maturityDate);
    const rate = parseRateExpression(rateText);

    if (!rate) warnings.push(`Nota ${note}: taxa "${rateText}" não interpretada`);
    // Conferências aritméticas do próprio extrato: pegam colunas deslocadas.
    if (!gross.minus(tax).minus(net).abs().lte('0.01')) {
      warnings.push(`Nota ${note}: bruto − IR/IOF ≠ líquido (${gross} − ${tax} ≠ ${net})`);
    }
    const expectedGross = applied.plus(accrued).minus(withdrawn).minus(discount);
    if (!expectedGross.minus(gross).abs().lte('0.01')) {
      warnings.push(`Nota ${note}: aplicação + rendimento − retirada − desconto ≠ bruto`);
    }

    // Custo remanescente: sem resgates é o valor aplicado; com resgate parcial, o principal
    // sai pró-rata (mesma premissa do IR sobre resgates parciais de RF).
    let costBasis = applied;
    if (withdrawn.gt(0)) {
      const base = applied.plus(accrued);
      costBasis = base.isZero() ? applied : applied.times(gross.plus(discount)).dividedBy(base).toDecimalPlaces(2);
      warnings.push(`Nota ${note}: houve resgate parcial — custo estimado pró-rata (${costBasis.toFixed(2)})`);
    }

    const productName = product || type;
    const liquidityDays = /liquidez diaria/.test(normalizeForMatch(productName)) ? 0 : undefined;
    const taxExempt = TAX_EXEMPT_TYPES.has(type);

    return {
      name: [productName, rateText, maturityDate ? `venc. ${g.maturityDate}` : undefined].filter(Boolean).join(' · '),
      externalRef: note,
      assetType: 'FIXED_INCOME',
      sourceCategory: productName,
      ...(liquidityDays !== undefined ? { liquidityDays } : {}),
      currency: 'BRL',
      costBasis: costBasis.toString(),
      grossValue: gross.toString(),
      taxEstimate: tax.toString(),
      netValue: net.toString(),
      fixedIncome: {
        issuer: ISSUER,
        ...(rate ? { indexer: rate.indexer, rateType: rate.rateType, rate: rate.rate } : {}),
        ...(issueDate ? { issueDate } : {}),
        ...(maturityDate ? { maturityDate } : {}),
        taxExempt,
      },
      source: { page, line },
    };
  }
}

/**
 * O extrato não traz o documento do titular; o Inter marca produtos PJ no nome
 * ("CDB LIQUIDEZ DIARIA PJ"). Sem essa marca, a conta é definida na revisão.
 */
function inferHolderType(positions: readonly RawPosition[]): { holderType?: HolderType } {
  return positions.some((p) => /\bPJ\b/.test(p.sourceCategory ?? '')) ? { holderType: 'PJ' } : {};
}
