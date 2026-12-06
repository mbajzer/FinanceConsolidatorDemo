// Ferramentas do analista: o modelo não recebe a carteira no prompt, consulta só o que a pergunta exige.
// Módulo puro (sem Deno, SDK nem banco): definições, validação das entradas e formatação dos resultados.
// As consultas ficam em index.ts, sempre com o cliente do usuário (o RLS limita tudo às linhas dele).

export const DIMENSIONS = ['ASSET_CLASS', 'STRATEGY', 'RF_INDEXER', 'LIQUIDITY', 'GEOGRAPHY', 'CURRENCY'] as const;
export const SCOPES = ['TOTAL', 'PF', 'PJ'] as const;
export const ASSET_TYPES = [
  'STOCK', 'FII', 'ETF', 'BDR', 'TREASURY', 'FIXED_INCOME', 'FUND', 'PENSION', 'CRYPTO', 'CASH', 'OTHER',
] as const;
export const POSITIONS_LIMIT = { default: 25, max: 100 } as const;

export type Dimension = (typeof DIMENSIONS)[number];
export type Scope = (typeof SCOPES)[number];
export type AssetType = (typeof ASSET_TYPES)[number];

// O tipo do SDK é Anthropic.Beta.BetaTool; aqui só o formato, para o módulo continuar sem dependências.
export const TOOLS = [
  {
    name: 'resumo_carteira',
    description:
      'Resumo da carteira consolidada do usuário: data da posição, patrimônio bruto e líquido, caixa, número de ' +
      'ativos e contas, pendências de classificação, avisos da importação e o saldo de cada conta por instituição ' +
      'e titular (PF/PJ). Use primeiro quando a pergunta envolver totais, saldos ou a carteira como um todo.',
    input_schema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'alocacao_carteira',
    description:
      'Distribuição da carteira em uma dimensão: valor bruto, líquido e peso (%) de cada grupo. Dimensões: ' +
      'ASSET_CLASS (classe de ativo), STRATEGY (estratégia), RF_INDEXER (renda fixa por indexador: pós, pré, ' +
      'inflação), LIQUIDITY (prazo de resgate), GEOGRAPHY, CURRENCY. Os códigos de grupo retornados para ' +
      'ASSET_CLASS são os aceitos pelo filtro `classe` de buscar_posicoes.',
    input_schema: {
      type: 'object',
      properties: {
        dimensao: { type: 'string', enum: [...DIMENSIONS] },
        escopo: {
          type: 'string', enum: [...SCOPES],
          description: 'TOTAL (padrão) = PF + PJ consolidados; PF ou PJ = só aquele titular.',
        },
      },
      required: ['dimensao'],
      additionalProperties: false,
    },
  },
  {
    name: 'buscar_posicoes',
    description:
      'Lista posições (ativos) da carteira com valor, peso, quantidade, custo, classificação, taxa, vencimento, ' +
      'liquidez e isenção de IR, da maior para a menor. Todos os filtros são opcionais e se combinam. ' +
      `Retorna no máximo \`limite\` posições (padrão ${POSITIONS_LIMIT.default}, máximo ${POSITIONS_LIMIT.max}) e ` +
      'também o total de posições e o valor somado de tudo o que passou nos filtros. Prefira filtrar a listar tudo.',
    input_schema: {
      type: 'object',
      properties: {
        texto: { type: 'string', description: 'Trecho do nome ou do ticker (sem diferenciar maiúsculas).' },
        classe: { type: 'string', description: 'Código de classe, ex.: TESOURO, RF_BANCARIA, FII, ACOES_BR.' },
        tipo: { type: 'string', enum: [...ASSET_TYPES] },
        titular: { type: 'string', enum: ['PF', 'PJ'] },
        indexador: { type: 'string', enum: ['CDI', 'SELIC', 'IPCA', 'IGPM', 'PRE'] },
        vencimento_ate: { type: 'string', description: 'Só títulos que vencem até esta data (AAAA-MM-DD).' },
        limite: { type: 'integer', minimum: 1, maximum: POSITIONS_LIMIT.max },
      },
      additionalProperties: false,
    },
  },
] as const;

export type ToolName = (typeof TOOLS)[number]['name'];
export const TOOL_STATUS: Record<ToolName, string> = {
  resumo_carteira: 'Consultando o resumo da sua carteira…',
  alocacao_carteira: 'Consultando a alocação da sua carteira…',
  buscar_posicoes: 'Consultando suas posições…',
};

export class ToolInputError extends Error {}

export interface AllocationInput { dimensao: Dimension; escopo: Scope }
export interface PositionsInput {
  texto: string | null; classe: string | null; tipo: AssetType | null; titular: 'PF' | 'PJ' | null;
  indexador: string | null; vencimentoAte: string | null; limite: number;
}

const record = (input: unknown): Record<string, unknown> => {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new ToolInputError('Entrada deve ser um objeto');
  return input as Record<string, unknown>;
};
function optionalText(value: unknown, field: string, max = 80): string | null {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string' || value.length > max) throw new ToolInputError(`${field} inválido`);
  return value.trim() || null;
}
function optionalEnum<T extends string>(value: unknown, allowed: readonly T[], field: string): T | null {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string' || !allowed.includes(value as T)) {
    throw new ToolInputError(`${field} deve ser um de: ${allowed.join(', ')}`);
  }
  return value as T;
}

// Com eager_input_streaming a API não valida a entrada contra o schema: a validação é toda daqui.
export function parseAllocationInput(input: unknown): AllocationInput {
  const r = record(input);
  const dimensao = optionalEnum(r.dimensao, DIMENSIONS, 'dimensao');
  if (!dimensao) throw new ToolInputError(`dimensao é obrigatória: ${DIMENSIONS.join(', ')}`);
  return { dimensao, escopo: optionalEnum(r.escopo, SCOPES, 'escopo') ?? 'TOTAL' };
}

export function parsePositionsInput(input: unknown): PositionsInput {
  const r = record(input);
  const vencimentoAte = optionalText(r.vencimento_ate, 'vencimento_ate', 10);
  if (vencimentoAte && (!/^\d{4}-\d{2}-\d{2}$/.test(vencimentoAte) || Number.isNaN(Date.parse(vencimentoAte)))) {
    throw new ToolInputError('vencimento_ate deve estar no formato AAAA-MM-DD');
  }
  const limite = r.limite ?? POSITIONS_LIMIT.default;
  if (typeof limite !== 'number' || !Number.isInteger(limite) || limite < 1 || limite > POSITIONS_LIMIT.max) {
    throw new ToolInputError(`limite deve ser um inteiro de 1 a ${POSITIONS_LIMIT.max}`);
  }
  const classe = optionalText(r.classe, 'classe', 40);
  if (classe && !/^[A-Z0-9_]+$/.test(classe)) throw new ToolInputError('classe deve ser um código, ex.: TESOURO');
  return {
    texto: optionalText(r.texto, 'texto'),
    classe,
    tipo: optionalEnum(r.tipo, ASSET_TYPES, 'tipo'),
    titular: optionalEnum(r.titular, ['PF', 'PJ'] as const, 'titular'),
    indexador: optionalEnum(r.indexador, ['CDI', 'SELIC', 'IPCA', 'IGPM', 'PRE'] as const, 'indexador'),
    vencimentoAte,
    limite,
  };
}

/** Linha de portfolio_positions como vem do banco (só as colunas lidas). */
export interface PositionRow {
  name: string; ticker: string | null; asset_type: string; holder_types: unknown;
  quantity: number | null; cost_basis: number | null; gross_value: number; net_value: number; weight_pct: number;
  issuer: string | null; indexer: string | null; rate_type: string | null; rate: number | null;
  maturity_date: string | null; tax_exempt: boolean | null; liquidity_days: number | null;
  asset_class_code: string | null; asset_class_name: string | null; strategy_name: string | null;
  rf_indexer_name: string | null; liquidity_name: string | null; geography_name: string | null;
  currency_name: string | null;
}
export const POSITION_COLUMNS =
  'name,ticker,asset_type,holder_types,quantity,cost_basis,gross_value,net_value,weight_pct,issuer,indexer,' +
  'rate_type,rate,maturity_date,tax_exempt,liquidity_days,asset_class_code,asset_class_name,strategy_name,' +
  'rf_indexer_name,liquidity_name,geography_name,currency_name';

/** Listas JSON gravadas no read model: strings ou objetos com label/name. */
export function jsonStrings(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (typeof item === 'string') return [item];
    if (item && typeof item === 'object') {
      const o = item as Record<string, unknown>;
      const text = [o.message, o.label, o.name].find((v): v is string => typeof v === 'string');
      return text ? [text] : [];
    }
    return [];
  });
}

export function rateLabel(p: Pick<PositionRow, 'rate' | 'rate_type' | 'indexer'>): string | null {
  if (p.rate == null || p.rate_type == null) return null;
  if (p.rate_type === 'PCT_OF_INDEX') return `${p.rate}% ${p.indexer ?? ''}`.trim();
  if (p.rate_type === 'INDEX_PLUS_SPREAD') return `${p.indexer ?? ''} + ${p.rate}%`.trim();
  if (p.rate_type === 'FIXED') return `Pré ${p.rate}%`;
  return null;
}

const round2 = (n: number) => Math.round(n * 100) / 100;
const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLocaleLowerCase('pt-BR');

/**
 * Aplica os filtros que o banco não aplicou (texto, titular e vencimento), ordena por valor e corta no limite.
 * Os filtros de igualdade em colunas simples (classe, tipo, indexador) já vêm aplicados na consulta.
 * Rótulos de conta ficam de fora: identificam o usuário e não ajudam na análise.
 */
export function selectPositions(rows: readonly PositionRow[], input: PositionsInput) {
  const text = input.texto ? norm(input.texto) : null;
  const matches = rows
    .filter((p) => !text || norm(`${p.name} ${p.ticker ?? ''}`).includes(text))
    .filter((p) => !input.titular || jsonStrings(p.holder_types).includes(input.titular))
    .filter((p) => !input.vencimentoAte || (p.maturity_date !== null && p.maturity_date.slice(0, 10) <= input.vencimentoAte))
    .sort((a, b) => b.gross_value - a.gross_value);
  return {
    total_posicoes: matches.length,
    valor_bruto_total: round2(matches.reduce((sum, p) => sum + p.gross_value, 0)),
    posicoes_omitidas: Math.max(0, matches.length - input.limite),
    posicoes: matches.slice(0, input.limite).map((p) => ({
      nome: p.name, ticker: p.ticker, tipo: p.asset_type, titular: jsonStrings(p.holder_types), valor_bruto: p.gross_value, valor_liquido: p.net_value, peso_pct: p.weight_pct,
      quantidade: p.quantity, custo: p.cost_basis, classe: p.asset_class_name, estrategia: p.strategy_name,
      indexador_rf: p.rf_indexer_name, liquidez: p.liquidity_name, prazo_resgate_dias: p.liquidity_days,
      geografia: p.geography_name, moeda: p.currency_name, emissor: p.issuer, taxa: rateLabel(p),
      vencimento: p.maturity_date, isento_ir: p.tax_exempt,
    })),
  };
}
