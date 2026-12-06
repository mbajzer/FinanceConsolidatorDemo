import type { AssetType } from '../../../domain/asset/index.js';
import type { HolderType } from '../../../domain/portfolio/index.js';
import {
  type DetectionResult, type ExtractedDocument, type ParsedStatement, type RawPosition,
  type StatementParser, type TextDocument, documentFingerprintText, normalizeForMatch,
} from '../../../application/ingestion/index.js';
import { parseBrDate, parseBrDecimal, parseIndexer } from '../shared/br-format.js';

/** Linha de cabeçalho que muda o contexto ("Renda Fixa", "Ações"...) das linhas seguintes. */
export interface SectionRule {
  /** Testado contra a linha normalizada (minúscula, sem acento). */
  readonly pattern: RegExp;
  readonly category: string;
  readonly assetType?: AssetType;
}

/**
 * Regex de uma linha de posição. Grupos nomeados reconhecidos:
 *   name, ticker, quantity, unitPrice, costBasis, grossValue, taxEstimate, netValue,
 *   issuer, indexer, rate, issueDate, maturityDate, graceDate
 * Valores no formato brasileiro são convertidos automaticamente.
 */
export interface RowRule {
  /** Testado contra a linha ORIGINAL (colunas separadas por 2+ espaços). */
  readonly pattern: RegExp;
  readonly assetType?: AssetType;
  /** Só aplica a regra dentro destas seções (category). */
  readonly sections?: readonly string[];
}

/**
 * Layout declarativo: para a maioria dos extratos tabulares, adicionar uma corretora
 * é escrever um LayoutSpec (sem código). Layouts complexos implementam StatementParser direto.
 */
export interface LayoutSpec {
  readonly key: string;
  readonly version: string;
  readonly institution: { readonly name: string; readonly cnpj?: string };
  readonly holderType?: HolderType;
  /** Testados contra o texto normalizado do documento inteiro. */
  readonly detect: { readonly all: readonly RegExp[]; readonly any?: readonly RegExp[] };
  /** Grupo `date` (dd/mm/aaaa). */
  readonly referenceDate?: RegExp;
  /** Grupo `ref` — será mascarado. */
  readonly accountRef?: RegExp;
  /** Grupo `total` — usado na reconciliação. */
  readonly reportedTotal?: RegExp;
  readonly sections?: readonly SectionRule[];
  readonly rows: readonly RowRule[];
}

const VALUE_GROUPS = ['quantity', 'unitPrice', 'costBasis', 'grossValue', 'taxEstimate', 'netValue'] as const;

export class GenericLayoutParser implements StatementParser {
  readonly key: string;
  readonly version: string;
  readonly institutionName: string;

  constructor(private readonly spec: LayoutSpec) {
    this.key = spec.key;
    this.version = spec.version;
    this.institutionName = spec.institution.name;
  }

  detect(doc: ExtractedDocument): DetectionResult {
    if (doc.format !== 'text') return { confidence: 0, reason: 'layout genérico só lê texto' };
    const text = documentFingerprintText(doc);
    const missing = this.spec.detect.all.filter((re) => !re.test(text));
    if (missing.length > 0) return { confidence: 0, reason: `assinatura ausente: ${missing.join(', ')}` };
    const any = this.spec.detect.any ?? [];
    const hits = any.filter((re) => re.test(text)).length;
    return { confidence: any.length === 0 ? 1 : 0.7 + 0.3 * (hits / any.length) };
  }

  parse(doc: ExtractedDocument): ParsedStatement {
    if (doc.format !== 'text') throw new Error(`${this.key}: documento não é texto`);
    const warnings: string[] = [];
    const positions: RawPosition[] = [];
    const fullText = doc.pages.flatMap((p) => p.lines).join('\n');
    let section: SectionRule | undefined;

    for (const page of doc.pages) {
      for (const line of page.lines) {
        const normalized = normalizeForMatch(line);
        const newSection = this.spec.sections?.find((s) => s.pattern.test(normalized));
        if (newSection) {
          section = newSection;
          continue;
        }
        const rule = this.spec.rows.find(
          (r) => (!r.sections || (section && r.sections.includes(section.category))) && r.pattern.test(line),
        );
        if (!rule) continue;
        const groups = line.match(rule.pattern)?.groups ?? {};
        const position = this.toPosition(groups, rule, section, page.number, line);
        if (position) positions.push(position);
        else warnings.push(`p.${page.number}: linha reconhecida sem valor bruto: "${line.trim()}"`);
      }
    }

    const dateRaw = this.spec.referenceDate ? fullText.match(this.spec.referenceDate)?.groups?.date : undefined;
    const ref = this.spec.accountRef ? fullText.match(this.spec.accountRef)?.groups?.ref : undefined;
    const totalRaw = this.spec.reportedTotal ? fullText.match(this.spec.reportedTotal)?.groups?.total : undefined;
    const referenceDate = parseBrDate(dateRaw);
    const reportedTotal = parseBrDecimal(totalRaw);
    if (this.spec.referenceDate && !referenceDate) warnings.push('Data de referência não encontrada');

    return {
      parser: { key: this.key, version: this.version },
      institution: { ...this.spec.institution },
      account: {
        ...(ref ? { ref: maskAccountRef(ref) } : {}),
        ...(this.spec.holderType ? { holderType: this.spec.holderType } : {}),
      },
      kind: 'POSITION',
      ...(referenceDate ? { referenceDate } : {}),
      ...(reportedTotal ? { reportedTotal } : {}),
      positions,
      transactions: [],
      warnings,
      notes: [],
    };
  }

  private toPosition(
    g: Record<string, string | undefined>,
    rule: RowRule,
    section: SectionRule | undefined,
    page: number,
    line: string,
  ): RawPosition | undefined {
    const values = Object.fromEntries(VALUE_GROUPS.map((k) => [k, parseBrDecimal(g[k])])) as Record<
      (typeof VALUE_GROUPS)[number],
      string | undefined
    >;
    if (!values.grossValue) return undefined;

    const assetType = rule.assetType ?? section?.assetType;
    const indexer = parseIndexer(g.indexer);
    const rate = parseBrDecimal(g.rate);
    const issueDate = parseBrDate(g.issueDate);
    const maturityDate = parseBrDate(g.maturityDate);
    const graceDate = parseBrDate(g.graceDate);
    const issuer = g.issuer?.trim();
    const hasFixedIncome = indexer || rate || issueDate || maturityDate || issuer;
    const name = g.name?.trim() || [issuer, g.indexer?.trim(), maturityDate].filter(Boolean).join(' ') || 'Sem nome';

    return {
      name,
      currency: 'BRL',
      grossValue: values.grossValue,
      ...(g.ticker ? { ticker: g.ticker.trim().toUpperCase() } : {}),
      ...(assetType ? { assetType } : {}),
      ...(section ? { sourceCategory: section.category } : {}),
      ...(values.quantity ? { quantity: values.quantity } : {}),
      ...(values.unitPrice ? { unitPrice: values.unitPrice } : {}),
      ...(values.costBasis ? { costBasis: values.costBasis } : {}),
      ...(values.taxEstimate ? { taxEstimate: values.taxEstimate } : {}),
      ...(values.netValue ? { netValue: values.netValue } : {}),
      ...(hasFixedIncome
        ? {
            fixedIncome: {
              ...(issuer ? { issuer } : {}),
              ...(indexer ? { indexer } : {}),
              ...(rate ? { rate } : {}),
              ...(issueDate ? { issueDate } : {}),
              ...(maturityDate ? { maturityDate } : {}),
              ...(graceDate ? { graceDate } : {}),
            },
          }
        : {}),
      source: { page, line: line.trim() },
    };
  }
}

/** Mantém só os 3 últimos dígitos, com prefixo fixo (não revela o tamanho): "12345678" → "******678". */
export function maskAccountRef(ref: string): string {
  const digits = ref.replace(/\D/g, '');
  // Já mascarado na origem ("******295"): normaliza para o mesmo formato.
  if (ref.includes('*')) return `******${digits.slice(-3)}`;
  return digits.length <= 3 ? digits : `******${digits.slice(-3)}`;
}
