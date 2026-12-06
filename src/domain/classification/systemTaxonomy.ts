import type { AllocationDimension } from './Taxonomy.js';

export interface SystemBucket {
  readonly dimension: AllocationDimension;
  readonly code: string;
  readonly name: string;
  readonly sortOrder: number;
}

/** Bucket da dimensão RF_INDEXER para tudo que não é renda fixa local (mantém a soma = 100%). */
export const NON_FIXED_INCOME = 'FORA_RF';

/**
 * Taxonomia padrão do sistema (buckets com user_id nulo). Fonte única: é sincronizada no banco
 * a cada inicialização (insere novos, atualiza nomes/ordem), então evoluí-la não exige migration.
 */
export const SYSTEM_TAXONOMY: readonly SystemBucket[] = [
  { dimension: 'ASSET_CLASS', code: 'TESOURO', name: 'Tesouro Direto', sortOrder: 10 },
  { dimension: 'ASSET_CLASS', code: 'RF_BANCARIA', name: 'CDB / LCI / LCA', sortOrder: 20 },
  { dimension: 'ASSET_CLASS', code: 'CREDITO_PRIVADO', name: 'Crédito Privado (Debêntures/CRI/CRA)', sortOrder: 30 },
  { dimension: 'ASSET_CLASS', code: 'FUNDOS_RF', name: 'Fundos de Renda Fixa', sortOrder: 40 },
  { dimension: 'ASSET_CLASS', code: 'MULTIMERCADO', name: 'Multimercados', sortOrder: 50 },
  { dimension: 'ASSET_CLASS', code: 'ACOES_BR', name: 'Ações Brasil', sortOrder: 60 },
  { dimension: 'ASSET_CLASS', code: 'FII', name: 'Fundos Imobiliários', sortOrder: 70 },
  { dimension: 'ASSET_CLASS', code: 'ETF_INTERNACIONAL', name: 'ETFs / Ativos Internacionais', sortOrder: 80 },
  { dimension: 'ASSET_CLASS', code: 'PREVIDENCIA', name: 'Previdência Privada', sortOrder: 90 },
  { dimension: 'ASSET_CLASS', code: 'CRIPTO', name: 'Criptoativos', sortOrder: 100 },
  { dimension: 'ASSET_CLASS', code: 'ALTERNATIVOS', name: 'Alternativos (Ouro etc.)', sortOrder: 110 },
  { dimension: 'ASSET_CLASS', code: 'CAIXA', name: 'Caixa / Saldo em conta', sortOrder: 120 },

  { dimension: 'STRATEGY', code: 'LIQUIDEZ', name: 'Liquidez / Reserva', sortOrder: 10 },
  { dimension: 'STRATEGY', code: 'RENDA_PASSIVA', name: 'Renda Passiva', sortOrder: 20 },
  { dimension: 'STRATEGY', code: 'CRESCIMENTO', name: 'Crescimento', sortOrder: 30 },
  { dimension: 'STRATEGY', code: 'PROTECAO', name: 'Proteção (Inflação / Hedge)', sortOrder: 40 },

  { dimension: 'RF_INDEXER', code: 'POS_FIXADO', name: 'Pós-fixado (CDI/Selic)', sortOrder: 10 },
  { dimension: 'RF_INDEXER', code: 'PREFIXADO', name: 'Prefixado', sortOrder: 20 },
  { dimension: 'RF_INDEXER', code: 'INFLACAO', name: 'Inflação (IPCA/IGP-M)', sortOrder: 30 },
  // Fundos/planos de RF que combinam pós, pré e inflação (ex.: IMA-Geral, gestão ativa de curva).
  { dimension: 'RF_INDEXER', code: 'MULTI_INDEXADOR', name: 'Multi-indexador (RF diversificada)', sortOrder: 40 },
  { dimension: 'RF_INDEXER', code: NON_FIXED_INCOME, name: 'Fora da renda fixa', sortOrder: 90 },

  { dimension: 'GEOGRAPHY', code: 'LOCAL', name: 'Brasil', sortOrder: 10 },
  { dimension: 'GEOGRAPHY', code: 'GLOBAL', name: 'Global', sortOrder: 20 },

  { dimension: 'CURRENCY', code: 'BRL', name: 'Real', sortOrder: 10 },
  { dimension: 'CURRENCY', code: 'USD', name: 'Dólar', sortOrder: 20 },

  { dimension: 'LIQUIDITY', code: 'D0_D1', name: 'Imediata (D+0/D+1)', sortOrder: 10 },
  { dimension: 'LIQUIDITY', code: 'D2_D30', name: 'Curta (até 30 dias)', sortOrder: 20 },
  { dimension: 'LIQUIDITY', code: 'D31_D365', name: 'Média (até 1 ano)', sortOrder: 30 },
  { dimension: 'LIQUIDITY', code: 'ACIMA_365', name: 'Longa / no vencimento', sortOrder: 40 },
];
