import {
  type DetectionResult, type ExtractedDocument, type ParsedStatement, type RawFixedIncome,
  type RawPosition, type StatementParser, documentFingerprintText,
} from '../../../application/ingestion/index.js';
import type { HolderType } from '../../../domain/portfolio/index.js';
import { type Decimal, dec, sum } from '../../../domain/shared/index.js';
import { maskAccountRef } from '../generic/GenericLayoutParser.js';
import { parseBrDate, parseBrDecimal, parseIndexer, parsePlainDecimal } from '../shared/br-format.js';

const N = String.raw`-?[\d.]+,\d{2}`; // valor monetário sem "R$"
const D = String.raw`\d{2}/\d{2}/\d{4}`;
const PAPERS = ['CDB', 'RDB', 'LCA', 'LCI', 'LCD', 'LIG', 'LF', 'LFS', 'CRA', 'CRI', 'DEB'];

/**
 * Linha de título: Emitente | Papel(*) | Indexador | Taxa | Aplicação | Liquidez Após |
 * Vencimento | Aplicado | Bruto | IOF | IR | Líquido. "*" no papel = marcado a mercado.
 * O emitente pode faltar (nome longo quebrado em linhas acima/abaixo).
 */
const PAPER_ROW = new RegExp(
  String.raw`^(?:(?<issuer>.+?)\s+)?(?<paper>${PAPERS.join('|')})(?<mtm>\*)?\s+` +
    String.raw`(?<indexer>P[óo]s|Pr[ée]|IPCA|CDI|SELIC|IGP-?M)\s+(?<rate>\d+(?:[.,]\d+)?)\s+` +
    String.raw`(?<issueDate>${D})\s+(?<graceDate>${D})\s+(?<maturityDate>${D})\s+` +
    String.raw`(?<applied>${N})\s+(?<gross>${N})\s+(?<iof>${N})\s+(?<ir>${N})\s+(?<net>${N})$`,
);
/** Valores na curva ("**") do título marcado a mercado imediatamente anterior. */
const CURVE_ROW = new RegExp(String.raw`^\*\*\s+(?<applied>${N})\s+(?<gross>${N})\s+(?<iof>${N})\s+(?<ir>${N})\s+(?<net>${N})$`);
const PAPER_TOTAL = new RegExp(String.raw`^TOTAL PAPEL (?<paper>\w+)\s+(?<applied>${N})\s+(?<gross>${N})\s+(?<iof>${N})\s+(?<ir>${N})\s+(?<net>${N})$`);
const CLASS_TOTAL = new RegExp(String.raw`^TOTAL CLASSE PAPEL\s+(?<applied>${N})\s+(?<gross>${N})\s+(?<iof>${N})\s+(?<ir>${N})\s+(?<net>${N})$`);
/**
 * Fundo. O cabeçalho do PDF é ambíguo; a ordem real (validada aritmeticamente) é:
 * Nome | Conta | Data última cota | Qtd cotas | Aplicado | Valor cota | Bruto | Rendimento | Tributos | Líquido
 */
const FUND_ROW = new RegExp(
  String.raw`^(?<name>.+?)\s+(?<account>\d{6,})\s+(?<quoteDate>${D})\s+(?<qty>[\d.]+,\d+)\s+(?<applied>${N})\s+` +
    String.raw`(?<price>[\d.]+,\d+)\s+(?<gross>${N})\s+(?<yield>${N})\s+(?<tax>${N})\s+(?<net>${N})$`,
);
const FUND_TOTAL = new RegExp(String.raw`^Saldo Final\s+(?<gross>${N})\s+(?<yield>${N})\s+(?<tax>${N})\s+(?<net>${N})$`);
const PORTFOLIO_NET_TOTAL = new RegExp(String.raw`^Total da Carteira \(L[íi]quido\)\s+R\$\s*(?<net>${N})$`);
const FIXED_INCOME_DATE = new RegExp(String.raw`POSI[ÇC][ÃA]O RENDA FIXA - (?<date>${D})`);
const HOLDER_DOC = /CPF\/CNPJ:\s*(?<doc>[\d./-]+)/;

/** Fragmento de nome de emitente quebrado: só letras/pontuação, sem números. */
const NAME_FRAGMENT = /^[A-ZÀ-Ü][A-ZÀ-Ü .,&/'-]*$/;
const FOOTER = /direitos reservados|^\d+ de \d+$/i;

const TAX_EXEMPT_PAPERS = new Set(['LCA', 'LCI', 'LIG', 'CRA', 'CRI']);
/** "Pós" com taxa ≥ isto é % do CDI; abaixo de IPCA_MAX é IPCA + spread; entre os dois é ambíguo. */
const PCT_OF_CDI_MIN = dec(40);
const IPCA_SPREAD_MAX = dec(20);
const TOLERANCE = dec('0.02');

const ISSUER_FALLBACK = 'Emitente não identificado';

type Groups = Record<string, string | undefined>;
type Section = 'NONE' | 'FIXED_INCOME' | 'FUNDS';

/**
 * "Extrato Consolidado em Investimentos" do Banco Daycoval: renda fixa (bancários e
 * crédito privado, distribuídos de vários emissores) + fundos.
 */
export class DaycovalConsolidatedParser implements StatementParser {
  readonly key = 'daycoval.extrato-consolidado';
  readonly version = '1.0.0';
  readonly institutionName = 'Banco Daycoval';

  detect(doc: ExtractedDocument): DetectionResult {
    if (doc.format !== 'text') return { confidence: 0 };
    const text = documentFingerprintText(doc);
    if (!text.includes('extrato consolidado') || !text.includes('daycoval')) return { confidence: 0 };
    const hits = [/posicao renda fixa/, /total classe papel/, /posicao fundos de investimento/].filter((re) => re.test(text)).length;
    return { confidence: 0.7 + 0.1 * hits };
  }

  parse(doc: ExtractedDocument): ParsedStatement {
    if (doc.format !== 'text') throw new Error(`${this.key}: documento não é texto`);
    const warnings: string[] = [];
    const notes: string[] = [];
    const positions: RawPosition[] = [];
    const fullText = doc.pages.flatMap((p) => p.lines).join('\n');
    const referenceDate = parseBrDate(fullText.match(FIXED_INCOME_DATE)?.groups?.date);
    if (!referenceDate) warnings.push('Data de posição ("POSIÇÃO RENDA FIXA - dd/mm/aaaa") não encontrada');

    const reported = { classGross: undefined as Decimal | undefined, fundGross: undefined as Decimal | undefined, net: undefined as Decimal | undefined };
    const paperTotals = new Map<string, Decimal>();
    const ipcaInferred: string[] = [];
    let section: Section = 'NONE';
    let fragments: string[] = [];
    let lastMtm: RawPosition | undefined;

    for (const page of doc.pages) {
      const lines = page.lines.map((l) => l.trim());
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i] as string;
        if (/^POSI[ÇC][ÃA]O RENDA FIXA/.test(line)) section = 'FIXED_INCOME';
        if (/^POSI[ÇC][ÃA]O FUNDOS/.test(line)) section = 'FUNDS';
        // Cabeçalhos de tabela (repetidos em cada página) zeram fragmentos pendentes.
        if (/^(Classe|Emitente|Papel|Fundo|Cota|Dt\.)\b/.test(line)) {
          fragments = [];
          continue;
        }

        let m: Groups | undefined;
        if ((m = line.match(PAPER_ROW)?.groups)) {
          let issuer = m.issuer?.trim();
          if (!issuer) {
            // Nome quebrado: parte acima (fragments) + parte abaixo (próxima linha).
            const next = lines[i + 1];
            const below = next && NAME_FRAGMENT.test(next) && !FOOTER.test(next) ? (i++, next) : undefined;
            issuer = [...fragments, below].filter(Boolean).join(' ') || ISSUER_FALLBACK;
            if (issuer === ISSUER_FALLBACK) warnings.push(`p.${page.number}: título sem emitente: "${line}"`);
          }
          const position = this.toPaperPosition(m, issuer, referenceDate, page.number, line, warnings, ipcaInferred);
          positions.push(position);
          lastMtm = m.mtm ? position : undefined;
          fragments = [];
        } else if ((m = line.match(CURVE_ROW)?.groups)) {
          // "**" após um título MTM = seus valores na curva; após um TOTAL = total na curva (ignorado).
          if (lastMtm?.pricing) {
            lastMtm.pricing.curveGrossValue = brl(m.gross).toString();
            lastMtm.pricing.curveNetValue = brl(m.net).toString();
          }
          lastMtm = undefined;
        } else if ((m = line.match(PAPER_TOTAL)?.groups)) {
          paperTotals.set(m.paper as string, brl(m.gross));
          lastMtm = undefined;
          fragments = [];
        } else if ((m = line.match(CLASS_TOTAL)?.groups)) {
          reported.classGross = brl(m.gross);
          lastMtm = undefined;
        } else if ((m = line.match(FUND_ROW)?.groups)) {
          positions.push(this.toFundPosition(m, page.number, line, warnings));
        } else if ((m = line.match(FUND_TOTAL)?.groups)) {
          reported.fundGross = brl(m.gross);
        } else if ((m = line.match(PORTFOLIO_NET_TOTAL)?.groups)) {
          reported.net = brl(m.net);
        } else if (section === 'FIXED_INCOME' && NAME_FRAGMENT.test(line) && !FOOTER.test(line)) {
          fragments.push(line);
        } else if (section !== 'NONE' && new RegExp(`(${PAPERS.join('|')})\\*?\\s+(P[óo]s|Pr[ée])\\s`).test(line)) {
          warnings.push(`p.${page.number}: linha de título não reconhecida: "${line}"`);
        }
      }
    }

    this.checkPaperTotals(positions, paperTotals, warnings);
    if (ipcaInferred.length > 0) {
      notes.push(
        `Indexador "Pós" com taxa < ${IPCA_SPREAD_MAX} interpretado como IPCA + spread em ${ipcaInferred.length} título(s): ${ipcaInferred.join(', ')}`,
      );
    }
    const netSum = sum(positions.map((p) => dec(p.netValue ?? p.grossValue)));
    if (reported.net && netSum.minus(reported.net).abs().gt(TOLERANCE)) {
      warnings.push(`Σ líquido (${netSum.toFixed(2)}) ≠ "Total da Carteira (Líquido)" (${reported.net.toFixed(2)})`);
    }
    if (!reported.classGross && positions.some((p) => p.fixedIncome)) warnings.push('"TOTAL CLASSE PAPEL" não encontrado');
    const reportedTotal = reported.classGross || reported.fundGross
      ? sum([reported.classGross, reported.fundGross].filter((v): v is Decimal => v !== undefined))
      : undefined;

    return {
      parser: { key: this.key, version: this.version },
      institution: { name: this.institutionName },
      account: inferHolderType(fullText),
      kind: 'POSITION',
      ...(referenceDate ? { referenceDate } : {}),
      ...(reportedTotal ? { reportedTotal: reportedTotal.toString() } : {}),
      positions,
      transactions: [],
      warnings,
      notes,
    };
  }

  private toPaperPosition(
    g: Groups,
    issuer: string,
    referenceDate: string | undefined,
    page: number,
    line: string,
    warnings: string[],
    ipcaInferred: string[],
  ): RawPosition {
    const paper = g.paper as string;
    const mtm = Boolean(g.mtm);
    const applied = brl(g.applied);
    const gross = brl(g.gross);
    const iof = brl(g.iof);
    const ir = brl(g.ir);
    const net = brl(g.net);
    const issueDate = parseBrDate(g.issueDate);
    const graceDate = parseBrDate(g.graceDate);
    const maturityDate = parseBrDate(g.maturityDate);
    const rate = parsePlainDecimal(g.rate) ?? '0';
    const label = `${paper} ${issuer} venc. ${g.maturityDate}`;

    if (!gross.minus(iof).minus(ir).minus(net).abs().lte(TOLERANCE)) {
      warnings.push(`${label}: bruto − IOF − IR ≠ líquido`);
    }

    const terms = this.resolveRate(g.indexer as string, dec(rate), label, warnings, ipcaInferred);
    // Isenção: LCI/LCA/CRI/CRA sempre; debênture só se incentivada — o extrato mostra IR zero com ganho.
    const taxExempt = TAX_EXEMPT_PAPERS.has(paper) || (paper === 'DEB' && ir.isZero() && gross.gt(applied));
    // Liquidez diária após a carência quando "Liquidez Após" é anterior ao vencimento e já passou.
    const dailyLiquidity = graceDate && maturityDate && referenceDate && graceDate < maturityDate && graceDate <= referenceDate;

    const fixedIncome: RawFixedIncome = {
      issuer,
      ...terms,
      ...(issueDate ? { issueDate } : {}),
      ...(maturityDate ? { maturityDate } : {}),
      ...(graceDate && graceDate !== maturityDate ? { graceDate } : {}),
      taxExempt,
    };
    return {
      name: `${paper} ${issuer} · ${describeRate(terms, rate)} · venc. ${g.maturityDate}`,
      assetType: 'FIXED_INCOME',
      sourceCategory: paper,
      ...(dailyLiquidity ? { liquidityDays: 0 } : {}),
      currency: 'BRL',
      costBasis: applied.toString(),
      grossValue: gross.toString(),
      taxEstimate: iof.plus(ir).toString(),
      netValue: net.toString(),
      fixedIncome,
      pricing: { method: mtm ? 'MTM' : 'CURVE' },
      source: { page, line },
    };
  }

  private resolveRate(
    rawIndexer: string,
    rate: Decimal,
    label: string,
    warnings: string[],
    ipcaInferred: string[],
  ): Pick<RawFixedIncome, 'indexer' | 'rateType' | 'rate'> {
    const explicit = parseIndexer(rawIndexer);
    if (explicit === 'PRE') return { indexer: 'PRE', rateType: 'FIXED', rate: rate.toString() };
    if (explicit && explicit !== 'CDI') return { indexer: explicit, rateType: 'INDEX_PLUS_SPREAD', rate: rate.toString() };
    if (/cdi/i.test(rawIndexer) || rate.gte(PCT_OF_CDI_MIN)) {
      return { indexer: 'CDI', rateType: 'PCT_OF_INDEX', rate: rate.toString() };
    }
    if (rate.lt(IPCA_SPREAD_MAX)) {
      ipcaInferred.push(label);
      return { indexer: 'IPCA', rateType: 'INDEX_PLUS_SPREAD', rate: rate.toString() };
    }
    warnings.push(`${label}: indexador "Pós" com taxa ${rate} é ambíguo (% do CDI ou índice + spread?)`);
    return { rate: rate.toString() };
  }

  private toFundPosition(g: Groups, page: number, line: string, warnings: string[]): RawPosition {
    const name = (g.name as string).trim();
    const qty = dec(parseBrDecimal(g.qty) ?? '0');
    const price = dec(parseBrDecimal(g.price) ?? '0');
    const applied = brl(g.applied);
    const gross = brl(g.gross);
    const accrued = brl(g.yield);
    const tax = brl(g.tax);
    const net = brl(g.net);
    // Conferências que também validam a ordem das colunas (o cabeçalho do PDF engana).
    if (!qty.times(price).minus(gross).abs().lte(dec('0.05'))) warnings.push(`Fundo ${name}: cotas × valor da cota ≠ bruto`);
    if (!applied.plus(accrued).minus(gross).abs().lte(TOLERANCE)) warnings.push(`Fundo ${name}: aplicado + rendimento ≠ bruto`);
    if (!gross.minus(tax).minus(net).abs().lte(TOLERANCE)) warnings.push(`Fundo ${name}: bruto − tributos ≠ líquido`);

    return {
      name,
      assetType: 'FUND',
      sourceCategory: 'Fundos de Investimento',
      currency: 'BRL',
      quantity: qty.toString(),
      unitPrice: price.toString(),
      costBasis: applied.toString(),
      grossValue: gross.toString(),
      taxEstimate: tax.toString(),
      netValue: net.toString(),
      // A linha de origem traz a conta do cotista: mascarada antes de sair do parser.
      source: { page, line: line.replace(g.account as string, maskAccountRef(g.account as string)) },
    };
  }

  /** Reconciliação por papel: aponta exatamente qual bloco perdeu linhas. */
  private checkPaperTotals(positions: readonly RawPosition[], totals: ReadonlyMap<string, Decimal>, warnings: string[]): void {
    for (const [paper, total] of totals) {
      const captured = sum(positions.filter((p) => p.sourceCategory === paper).map((p) => dec(p.grossValue)));
      if (captured.minus(total).abs().gt(TOLERANCE)) {
        warnings.push(`TOTAL PAPEL ${paper}: capturado ${captured.toFixed(2)} ≠ informado ${total.toFixed(2)}`);
      }
    }
  }
}

const brl = (raw: string | undefined): Decimal => dec(parseBrDecimal(raw) ?? '0');

function describeRate(terms: Pick<RawFixedIncome, 'indexer' | 'rateType'>, rate: string): string {
  const pct = rate.replace('.', ',');
  if (terms.rateType === 'PCT_OF_INDEX') return `${pct}% ${terms.indexer}`;
  if (terms.rateType === 'INDEX_PLUS_SPREAD') return `${terms.indexer} + ${pct}%`;
  if (terms.rateType === 'FIXED') return `Pré ${pct}%`;
  return `Pós ${pct}`;
}

/** Usa o CPF/CNPJ só para decidir PF/PJ — o número nunca sai do parser. */
function inferHolderType(text: string): { holderType?: HolderType } {
  const digits = text.match(HOLDER_DOC)?.groups?.doc?.replace(/\D/g, '');
  if (digits?.length === 11) return { holderType: 'PF' };
  if (digits?.length === 14) return { holderType: 'PJ' };
  return {};
}
