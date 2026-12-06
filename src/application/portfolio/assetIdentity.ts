import type { Asset } from '../../domain/asset/index.js';

/** Maiúsculas, sem acento, espaços colapsados — base de todas as chaves. */
export const normKey = (s: string | undefined): string =>
  (s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();

const PAPER = /^(CDB|RDB|LCA|LCI|LCD|LIG|LC|LFS|LF|LH|CRA|CRI|DEB|CPR|CCB)\b/;

/** Papel de renda fixa a partir do rótulo da corretora ou do nome ("Debênture" → DEB). */
export function derivePaper(...candidates: (string | undefined)[]): string | undefined {
  for (const c of candidates) {
    const t = normKey(c).replace(/^DEBENTURE/, 'DEB');
    const m = t.match(PAPER);
    if (m) return m[1];
  }
  return undefined;
}

/** Código do título público pelo nome usado nas corretoras ("NTNB PRINC ago/2040", "LFT mar/2027"). */
export function treasuryCode(name: string): string {
  const t = normKey(name).replace(/TESOURO\s+/, '');
  if (/^LFT\b|SELIC/.test(t)) return 'LFT';
  if (/^LTN\b|PREFIXADO(?! COM)/.test(t)) return 'LTN';
  if (/^NTN-?F\b|PREFIXADO COM/.test(t)) return 'NTN-F';
  if (/^NTN-?B1\b|RENDA\+|EDUCA\+/.test(t)) return 'NTN-B1';
  if (/^NTN-?B\s*PRINC|IPCA\+(?! COM)/.test(t)) return 'NTN-B-PRINC';
  if (/^NTN-?B\b|IPCA\+ COM/.test(t)) return 'NTN-B';
  return t;
}

/**
 * Chave natural determinística do ativo, para reconhecer o MESMO ativo vindo de corretoras
 * diferentes (PETR4 na XP e no Inter) e separar instrumentos distintos (duas notas de CDB).
 *
 * Prioridade: ISIN > ticker > título público (código + vencimento) > renda fixa (instituição +
 * nº da nota, ou instituição + termos) > CNPJ > nome do fundo.
 * Renda fixa privada sem ISIN é sempre por instituição: sem código universal, juntar o
 * "mesmo" CRA de duas corretoras pelos termos seria arriscado.
 */
export function assetIdentityKey(asset: Omit<Asset, 'id'>, institution: string, externalRef?: string): string {
  if (asset.isin) return `ISIN:${asset.isin.toUpperCase()}`;
  if (asset.type === 'CASH') return `CASH:${asset.currency}:${normKey(asset.name)}`;
  if (asset.ticker && asset.type !== 'FIXED_INCOME' && asset.type !== 'TREASURY') return `TICKER:${asset.ticker.toUpperCase()}`;
  if (asset.type === 'TREASURY') {
    return `TREASURY:${treasuryCode(asset.name)}:${asset.fixedIncome?.maturityDate ?? normKey(asset.name)}`;
  }
  if (asset.type === 'FIXED_INCOME') {
    const inst = normKey(institution);
    if (externalRef) return `FI:${inst}:REF:${externalRef}`;
    const fi = asset.fixedIncome;
    // Sem vencimento os termos não distinguem títulos ("LCI liquidez 6 meses" x "9 meses",
    // ambos só "LCI"): nesse caso o nome dado pela instituição é a identidade.
    if (!fi?.maturityDate) return `FI:${inst}:NAME:${normKey(asset.name)}`;
    const terms = [fi.paper, normKey(fi.issuer), fi.indexer, fi.rateType, fi.rate, fi.issueDate, fi.maturityDate];
    return `FI:${inst}:${terms.map((t) => t ?? '').join(':')}`;
  }
  if (asset.cnpj) return `CNPJ:${asset.cnpj.replace(/\D/g, '')}`;
  if (asset.type === 'FUND' || asset.type === 'PENSION') return `FUND:${normKey(asset.name)}`;
  return `${asset.type}:${normKey(asset.name)}`;
}
