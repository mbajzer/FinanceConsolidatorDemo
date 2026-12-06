/** Dados cadastrais públicos de um fundo (ex.: CVM — Extrato de Informações). */
export interface FundInfo {
  readonly cnpj: string;
  readonly name: string;
  /** D+N total do resgate: conversão da cota + pagamento. */
  readonly redemptionDays?: number;
  readonly investsAbroad?: boolean;
  readonly referenceDate?: string;
}

export interface FundMatch {
  readonly fund: FundInfo;
  /** 0–1: fração dos termos do nome pesquisado presentes no nome cadastrado. */
  readonly coverage: number;
  /** 0–1: similaridade de Jaccard entre os conjuntos de termos. */
  readonly similarity: number;
  /** Alta só quando o casamento é inequívoco (nome completo e sem empate). */
  readonly confidence: 'ALTA' | 'BAIXA';
}

/** Porta para cadastros públicos de fundos. Busca por CNPJ (exata) ou por nome (aproximada). */
export interface FundRegistry {
  byCnpj(cnpj: string): FundInfo | undefined;
  bestMatchByName(name: string): FundMatch | undefined;
}
