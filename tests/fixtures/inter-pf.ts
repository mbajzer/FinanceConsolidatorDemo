import type { TextDocument } from '../../src/application/ingestion/index.js';

/**
 * Réplica ANONIMIZADA do "Relatório Consolidado" mensal do Inter. Reproduz o defeito de
 * fonte do original: "(", ")", "-" e "fi" saem como U+0000.
 * Seções: Pós 2.010 + RV 2.000 + Global 1.000 + FIIs 990 = 6.000; eventos 5 + 10 = 15.
 */
const Z = '\u0000';
const tableHeader = [
  'Saldo Anterior  Aplicações  Resgates  Eventos  Saldo Bruto Rentabilidade no  Rentabilidade em 12  Desde o início  Part.',
  'Ativos',
  `31/08/2026 ${Z}R$${Z}  ${Z}R$${Z}  ${Z}R$${Z}  ${Z}R$${Z}  30/09/2026 ${Z}R$${Z}  mês ${Z}%${Z}  meses ${Z}%${Z}  ${Z}%${Z}  ${Z}%${Z}`,
];

export const interPfReport = (o: { events?: string; withoutBrand?: boolean } = {}): TextDocument => ({
  format: 'text',
  origin: 'pdf',
  pages: [
    { number: 1, lines: ['Relatório Consolidado', 'Setembro - 2026'] },
    {
      number: 2,
      lines: [
        'Resumo',
        'Patrimônio em 30/09/2026  Aplicações no mês  Resgates no mês  Eventos financeiros no mês',
        'R$ 6.000,00  R$ 0,00  R$ 0,00  R$ 15,00',
        `Ganhos ${Z}nanceiros`,
      ],
    },
    {
      number: 3,
      lines: [
        'Posição detalhada',
        'Posição detalhada por ativo da sua carteira agrupada por estratégia.',
        `Pós-fixado - 33,50%  ${o.withoutBrand ? 'Banco Qualquer' : 'Banco Inter'} - 16,83%`,
      ],
    },
    {
      number: 4,
      lines: [
        ...tableHeader,
        'Pós-fixado',
        `LCA EXEMPLO LIQUIDEZ CDI ${Z}10/03/2027${Z}  Isento  1.000,00  0,00  0,00  0,00  1.010,00  1,00  10,00  10,00  16,83`,
        'LCI LIQUIDEZ 6 MESES  Isento  990,00  0,00  0,00  0,00  1.000,00  1,01  5,10  5,10  16,67',
        'Sub-total Pós-fixado  1.990,00  0,00  0,00  0,00  2.010,00  -  -  -  33,50',
        'Renda Variável',
        `IVVB11  1.004,00  0,00  0,00  0,00  1.000,00  ${Z}0,40  11,90  112,71  16,67`,
        'REAL FUNDO FIA  480,00  0,00  0,00  0,00  500,00  4,02  9,20  76,80  8,33',
        `ABCD3  510,00  0,00  0,00  0,00  500,00  ${Z}1,96  1,43  ${Z}20,26  8,33`,
        'Sub-total Renda Variável  1.994,00  0,00  0,00  0,00  2.000,00  -  -  -  33,33',
        'Global',
        'BEXM39  990,00  0,00  0,00  5,00  1.000,00  1,52  41,81  201,09  16,67',
        'Relatório Consolidado - Setembro/2026',
      ],
    },
    {
      number: 5,
      lines: [
        ...tableHeader,
        'Sub-total Global  990,00  0,00  0,00  5,00  1.000,00  -  -  -  16,67',
        'Fundos Listados',
        `ABCD11  1.000,00  0,00  0,00  10,00  990,00  ${Z}0,00  1,80  21,69  16,50`,
        'Sub-total Fundos Listados  1.000,00  0,00  0,00  10,00  990,00  -  -  -  16,50',
        `Total  5.974,00  0,00  0,00  ${o.events ?? '15,00'}  6.000,00  1,31  10,55  30,36  100,00`,
      ],
    },
    {
      number: 6,
      lines: [
        'Movimentações no mês',
        'Extrato das movimentações feitas durante o mês de Setembro/2026',
        '24 de Setembro de 2026',
        'Crédito Evento B3  * Prov * Dividendos 10 Bexm39  R$ 5,00',
        '15 de Setembro de 2026',
        'Crédito Evento B3  * Prov * Rendimento 20 Abcd11  R$ 10,00',
      ],
    },
  ],
});
