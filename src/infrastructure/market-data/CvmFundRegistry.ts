import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { FundInfo, FundMatch, FundRegistry } from '../../application/portfolio/FundRegistry.js';
import { parseCsv } from '../extraction/CsvExtractor.js';

export const CVM_DATA_DIR = 'data/cvm';
export const CVM_EXTRATO_URL = (year: number) => `https://dados.cvm.gov.br/dados/FI/DOC/EXTRATO/DADOS/extrato_fi_${year}.csv`;

/** Termos genéricos de denominação de fundos (não ajudam a distinguir um fundo de outro). */
const STOP = new Set(
  ('FUNDO FUNDOS DE DA DO DAS DOS EM E FI FIC FIF FICFI FICFIF FIQ COTAS COTA CLASSE CLASSES INVESTIMENTO ' +
    'INVESTIMENTOS FINANCEIRO RL RESP RESPONSABILIDADE LIMITADA LTDA SUBCLASSE I II III A B').split(' '),
);
const tokens = (s: string): string[] =>
  s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9&+]+/g, ' ').split(' ').filter((t) => t && !STOP.has(t));

/**
 * Cadastro de fundos a partir do "Extrato de Informações" da CVM (dados abertos, gratuito),
 * baixado por `npm run cvm:baixar` para data/cvm. Mantém o registro mais recente por CNPJ.
 */
export class CvmFundRegistry implements FundRegistry {
  private readonly funds: (FundInfo & { tokens: ReadonlySet<string> })[];
  private readonly cnpjIndex: Map<string, FundInfo>;

  private constructor(funds: FundInfo[]) {
    this.funds = funds.map((f) => ({ ...f, tokens: new Set(tokens(f.name)) }));
    this.cnpjIndex = new Map(funds.map((f) => [f.cnpj, f]));
  }

  get size(): number {
    return this.funds.length;
  }

  /** Carrega os extrato_fi_*.csv do diretório; sem arquivos, registro vazio (sugestões desligadas). */
  static load(dir = CVM_DATA_DIR): CvmFundRegistry {
    if (!existsSync(dir)) return new CvmFundRegistry([]);
    const latest = new Map<string, FundInfo>();
    for (const file of readdirSync(dir).filter((f) => /^extrato_fi_\d{4}\.csv$/.test(f)).sort()) {
      const text = new TextDecoder('windows-1252').decode(readFileSync(join(dir, file)));
      const [header, ...rows] = parseCsv(text, ';');
      const col = (name: string) => (header ?? []).indexOf(name);
      const [cCnpj, cName, cDate, cConv, cPay, cExt] = [
        'CNPJ_FUNDO_CLASSE', 'DENOM_SOCIAL', 'DT_COMPTC', 'QT_DIA_RESGATE_COTAS', 'QT_DIA_PAGTO_RESGATE', 'INVEST_EXTERIOR',
      ].map(col) as [number, number, number, number, number, number];
      for (const r of rows) {
        const cnpj = String(r[cCnpj] ?? '').replace(/\D/g, '');
        const name = String(r[cName] ?? '');
        if (!cnpj || !name) continue;
        const date = String(r[cDate] ?? '');
        const prev = latest.get(cnpj);
        if (prev?.referenceDate && prev.referenceDate >= date) continue;
        const conv = Number(r[cConv] ?? 0) || 0;
        const pay = Number(r[cPay]);
        latest.set(cnpj, {
          cnpj,
          name,
          ...(Number.isFinite(pay) && r[cPay] !== null ? { redemptionDays: conv + pay } : {}),
          ...(r[cExt] ? { investsAbroad: r[cExt] === 'S' } : {}),
          ...(date ? { referenceDate: date } : {}),
        });
      }
    }
    return new CvmFundRegistry([...latest.values()]);
  }

  /** Carrega só no primeiro uso (o cadastro tem dezenas de MB). */
  static lazy(dir = CVM_DATA_DIR): FundRegistry {
    let registry: CvmFundRegistry | undefined;
    const get = () => (registry ??= CvmFundRegistry.load(dir));
    return { byCnpj: (cnpj) => get().byCnpj(cnpj), bestMatchByName: (name) => get().bestMatchByName(name) };
  }

  byCnpj(cnpj: string): FundInfo | undefined {
    return this.cnpjIndex.get(cnpj.replace(/\D/g, ''));
  }

  bestMatchByName(name: string): FundMatch | undefined {
    const query = [...new Set(tokens(name))];
    if (query.length === 0) return undefined;
    const scored = this.funds
      .map((f) => {
        const hits = query.filter((t) => f.tokens.has(t)).length;
        return { f, coverage: hits / query.length, similarity: hits / new Set([...query, ...f.tokens]).size };
      })
      .filter((s) => s.coverage >= 0.75)
      .sort((a, b) => b.coverage - a.coverage || b.similarity - a.similarity);
    const [best, second] = scored;
    if (!best) return undefined;
    const { tokens: _t, ...fund } = best.f;
    // Inequívoco: todos os termos presentes, nome cadastrado próximo e sem empate com o 2º.
    const unambiguous = best.coverage === 1 && best.similarity >= 0.6 && (!second || second.coverage < 1 || second.similarity < best.similarity);
    return { fund, coverage: best.coverage, similarity: best.similarity, confidence: unambiguous ? 'ALTA' : 'BAIXA' };
  }
}
