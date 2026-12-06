import type { TextDocument } from '../../src/application/ingestion/index.js';

/**
 * Réplica ANONIMIZADA do "Extrato de Posição de Renda Fixa" do Inter, no formato que o
 * PdfTextExtractor produz. Estrutura idêntica ao original; notas, conta e valores fictícios.
 */
const header = (page: number) => [
  'EXTRATO DE POSIÇÃO DE RENDA FIXA',
  'Emissão: 01/10/2026',
  'Av. Barbacena, 1219 - Santo Agostinho, Belo Horizonte/MG - CEP: 30190-924',
  'www.inter.co',
  'Agência:  001  Conta:  99887766  Posição em: 30/09/2026',
  ...(page === 1 ? ['EXTRATO DE POSIÇÃO DE RENDA FIXA'] : []),
];

const columns = [
  'Data  Valor  Tipo  Taxa  Valor  Valor  Valor  Valor  Valor Previsão  Valor',
  'Nota  Data Início  IR/IOF',
  'Vencimento  Aplicação  Aplicação  Aplicação  Rendimento  Retirada  Desconto  Bruto  Desconto  Líquido',
];

const footer = (page: number, total: number) => [
  'Ouvidoria: 0800 000 0000 - ouvidoria@bancointer.com.br',
  `Página ${page} de ${total}`,
];

export interface InterFixtureOptions {
  /** Substitui a primeira nota (para testar linhas malformadas). */
  readonly firstNoteLine?: string;
}

export const interPjStatement = (options: InterFixtureOptions = {}): TextDocument => ({
  format: 'text',
  origin: 'pdf',
  pages: [
    {
      number: 1,
      lines: [
        ...header(1),
        'CDB LIQUIDEZ DIARIA PJ',
        'Valor Bruto Total: R$ 15.300,00  Valor Líquido Total: R$ 15.232,50  Valor Aplicado Total: R$ 15.000,00',
        ...columns,
        options.firstNoteLine ??
          '100000001  01/06/2026  01/06/2028  R$ 10.000,00  CDB  100% do CDI  R$ 200,00  R$ 0,00  R$ 0,00  R$ 10.200,00  R$ 45,00  R$ 10.155,00  22,5%',
        '100000002  15/07/2026  15/07/2028  R$ 5.000,00  CDB  102% do CDI  R$ 100,00  R$ 0,00  R$ 0,00  R$ 5.100,00  R$ 22,50  R$ 5.077,50  22,5%',
        ...footer(1, 2),
      ],
    },
    {
      number: 2,
      lines: [
        ...header(2),
        'LCA PJ',
        'Valor Bruto Total: R$ 6.300,00  Valor Líquido Total: R$ 6.300,00  Valor Aplicado Total: R$ 8.000,00',
        ...columns,
        // Resgate parcial: aplicou 8.000, rendeu 400, resgatou 2.100 → bruto 6.300
        '100000003  10/01/2026  10/01/2029  R$ 8.000,00  LCA  IPCA + 6,50%  R$ 400,00  R$ 2.100,00  R$ 0,00  R$ 6.300,00  R$ 0,00  R$ 6.300,00  0%',
        ...footer(2, 2),
      ],
    },
  ],
});
