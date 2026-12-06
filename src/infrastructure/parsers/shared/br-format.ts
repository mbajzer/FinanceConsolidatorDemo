import { dec } from '../../../domain/shared/index.js';
import type { FixedIncomeIndexer, FixedIncomeRateType } from '../../../domain/asset/index.js';
import { normalizeForMatch } from '../../../application/ingestion/index.js';

/**
 * "R$ 1.234,56" → "1234.56" | "-1.234,56" e "(1.234,56)" → "-1234.56" | "110,00%" → "110".
 * Retorna undefined se não houver número reconhecível.
 */
export function parseBrDecimal(raw: string | undefined | null): string | undefined {
  if (raw == null) return undefined;
  let text = raw.replace(/ /g, ' ').trim();
  if (!text || text === '-') return undefined;
  const negative = /^\(.*\)$/.test(text) || /^-/.test(text.replace(/^R\$\s*/i, '')) || /-\s*$/.test(text);
  text = text.replace(/[^\d,.]/g, '');
  if (!/\d/.test(text)) return undefined;
  // Formato BR: "." milhar, "," decimal. Sem vírgula, pontos são milhar (ex.: "1.234").
  const normalized = text.includes(',') ? text.replace(/\./g, '').replace(',', '.') : text.replace(/\./g, '');
  try {
    const value = dec(normalized);
    return (negative ? value.negated() : value).toString();
  } catch {
    return undefined;
  }
}

/**
 * Número com ponto OU vírgula como separador decimal e sem milhar ("110.00", "8,58").
 * Para colunas de taxa — parseBrDecimal("110.00") daria 11000.
 */
export function parsePlainDecimal(raw: string | undefined | null): string | undefined {
  const text = raw?.trim();
  if (!text || !/^-?\d+(?:[.,]\d+)?$/.test(text)) return undefined;
  return dec(text.replace(',', '.')).toString();
}

/** "17/04/2024" → "2024-04-17"; valida dia/mês. */
export function parseBrDate(raw: string | undefined | null): string | undefined {
  const m = raw?.trim().match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!m) return undefined;
  const [, dd, mm, yyyy] = m as unknown as [string, string, string, string];
  const iso = `${yyyy}-${mm}-${dd}`;
  const d = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(iso) ? iso : undefined;
}

/** "20/01/27" → "2027-01-20" (anos 00–69 = 20xx; 70–99 = 19xx). Também aceita dd/mm/aaaa. */
export function parseBrShortDate(raw: string | undefined | null): string | undefined {
  const m = raw?.trim().match(/^(\d{2})\/(\d{2})\/(\d{2})$/);
  if (!m) return parseBrDate(raw);
  const yy = Number(m[3]);
  return parseBrDate(`${m[1]}/${m[2]}/${yy < 70 ? 2000 + yy : 1900 + yy}`);
}

const MONTHS: Record<string, string> = {
  janeiro: '01', fevereiro: '02', marco: '03', abril: '04', maio: '05', junho: '06',
  julho: '07', agosto: '08', setembro: '09', outubro: '10', novembro: '11', dezembro: '12',
};

/** "29 de Setembro de 2026" → "2026-09-29". */
export function parseBrLongDate(raw: string | undefined | null): string | undefined {
  const m = raw ? normalizeForMatch(raw).match(/^(\d{1,2}) de ([a-z]+) de (\d{4})$/) : null;
  const month = m ? MONTHS[m[2] as string] : undefined;
  return m && month ? parseBrDate(`${(m[1] as string).padStart(2, '0')}/${month}/${m[3]}`) : undefined;
}

/** "100% do CDI", "Pós", "IPCA +", "Pré", "Selic" → indexador canônico. */
export function parseIndexer(raw: string | undefined | null): FixedIncomeIndexer | undefined {
  if (!raw) return undefined;
  const t = normalizeForMatch(raw);
  if (t.includes('ipca')) return 'IPCA';
  if (t.includes('igp')) return 'IGPM';
  if (t.includes('selic')) return 'SELIC';
  if (t.includes('cdi') || t.startsWith('pos')) return 'CDI';
  if (t.startsWith('pre') || t.includes('prefixad')) return 'PRE';
  return undefined;
}

export interface RateExpression {
  readonly indexer: FixedIncomeIndexer;
  readonly rateType: FixedIncomeRateType;
  /** Pontos: 110 (=110% do CDI), 6.5 (=IPCA + 6,5%), 12.5 (=pré 12,5% a.a.). */
  readonly rate: string;
}

const NUM = String.raw`(\d+(?:[.,]\d+)?)`;

/**
 * Interpreta a taxa contratada como aparece nos extratos:
 *   "100% do CDI", "110% CDI", "CDI + 1,5%", "IPCA + 6,00%", "SELIC + 0,1%", "12,50% a.a.", "Pré 12,5%"
 */
export function parseRateExpression(raw: string | undefined | null): RateExpression | undefined {
  if (!raw) return undefined;
  const t = normalizeForMatch(raw);
  const num = (s: string | undefined) => (s ? parseBrDecimal(s) : undefined);

  const pctOf = t.match(new RegExp(String.raw`${NUM}\s*%\s*(?:d[oa]\s+)?(cdi|di|selic)\b`));
  if (pctOf) {
    const rate = num(pctOf[1]);
    return rate ? { indexer: pctOf[2] === 'selic' ? 'SELIC' : 'CDI', rateType: 'PCT_OF_INDEX', rate } : undefined;
  }
  // Spread sobre índice: "IPCA + 6%", "CDI + 1,5%".
  const spread = t.match(new RegExp(String.raw`(ipca|igp-?m|cdi|selic)\s*\+\s*${NUM}\s*%?`));
  if (spread) {
    const indexer = parseIndexer(spread[1]);
    const rate = num(spread[2]);
    return indexer && rate ? { indexer, rateType: 'INDEX_PLUS_SPREAD', rate } : undefined;
  }
  const pre = t.match(new RegExp(String.raw`^(?:pre(?:fixado)?\s*)?${NUM}\s*%\s*(?:a\.?\s*a\.?)?$`));
  if (pre) {
    const rate = num(pre[1]);
    return rate ? { indexer: 'PRE', rateType: 'FIXED', rate } : undefined;
  }
  return undefined;
}
