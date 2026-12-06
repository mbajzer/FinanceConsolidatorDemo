import type { TextDocument } from '../../src/application/ingestion/index.js';

/**
 * Réplica ANONIMIZADA do "Relatório de Investimentos — Visão 360°" do BTG. Mantém as
 * armadilhas: RF em 3 linhas com a taxa dividida, nomes internacionais quebrados antes e
 * depois da linha de valores, ISIN/ticker fechando o item, caixa em duas contas.
 * Mercados: RF 3.000 + Fundos 2.000 + Internacional 3.000 + RV 2.500 + CC 100 = 10.600.
 */
const header = (market: string, institution: string) => ['Carteira de Investimentos', market, 'Atualização: 30/09/2026  Valores em BRL', institution];

export const btgStatement = (o: { extraInstitution?: string; rfTotal?: string } = {}): TextDocument => ({
  format: 'text',
  origin: 'pdf',
  pages: [
    { number: 1, lines: ['Relatório de', 'Investimentos', 'Visão 360°', 'Ful*** ***nho', 'Conta investimento ******123', 'Gerado em 30/09/2026 10:00'] },
    {
      number: 2,
      lines: [
        'Visão do patrimônio', 'Total do patrimônio: BRL 10.600,00', 'Atualização: 30/09/2026',
        '*Os valores apresentados nos gráficos acima foram calculados com base na taxa de câmbio do dia 29/09/2026, de R$ 5,00 por dólar.',
      ],
    },
    {
      number: 3,
      lines: [
        'Instituições', 'Alocação por instituições', 'Instituição  Percentual  Moeda  Valor bruto',
        'BTG Investimentos  71,70%  BRL  7.600,00',
        'BTG Internacional Investimentos  28,30%  BRL  3.000,00',
        ...(o.extraInstitution ? [`${o.extraInstitution}  1,00%  BRL  100,00`] : []),
        'Total  100%  BRL  10.600,00',
      ],
    },
    {
      number: 4,
      lines: [
        'Distribuição por mercado', 'Mercados  Percentual  Moeda  Valor bruto',
        `Renda Fixa  28,30%  BRL  ${o.rfTotal ?? '3.000,00'}`,
        'Fundos de Investimento  18,87%  BRL  2.000,00',
        'Internacional  28,30%  BRL  3.000,00',
        'Renda Variável  23,58%  BRL  2.500,00',
        'Conta Corrente  0,94%  BRL  100,00',
        'Total  100,00%  10.600,00',
      ],
    },
    { number: 5, lines: [...header('Internacional', 'BTG Internacional Investimentos'), 'Conta Corrente de Investimentos', 'Data  Saldo', '30/09/2026  40,00'] },
    {
      number: 6,
      lines: [
        ...header('Internacional', 'BTG Internacional Investimentos'),
        'MUTUAL FUND', 'Nome', 'Quantidade  Preço  Preço Médio  Custo base  Saldo  Atualização', 'Ativo',
        'FUNDO GLOBAL', 'EXEMPLO "A"',
        '(USD) ACC  10,00  100,00  90,00  900,00  1.000,00  29/09/26',
        'LU0000000001',
        'OUTRO FUNDO HIGH YIELD',
        '1,00  1.000,00  950,00  950,00  1.000,00  29/09/26',
        'ACC',
        'LU0000000002',
        'Total  2.000,00',
      ],
    },
    {
      number: 7,
      lines: [
        ...header('Internacional', 'BTG Internacional Investimentos'),
        'ETF', 'Ativo  Preço  Custo', 'Quantidade  Preço  Saldo  Atualização', 'Exchange  Médio  base',
        'Exemplo ETF Trust',
        '2,00  500,00  400,00  800,00  1.000,00  29/09/26',
        'EXM | NASDAQ',
        'Total  1.000,00',
      ],
    },
    { number: 8, lines: [...header('Conta Corrente', 'BTG Investimentos'), 'Conta Corrente de Investimentos', 'Data  Saldo', '30/09/2026  60,00'] },
    {
      number: 9,
      lines: [
        ...header('Renda Fixa', 'BTG Investimentos'),
        'LCA', 'Produto  Taxa de', 'Vencimento  Quantidade  Preço  Saldo líquido  Saldo bruto  Atualização', 'Emissor  aplicação',
        'LCA  IPCA +',
        '20/01/27  1,00  1.000,0000  1.000,00  1.000,00  29/09/26',
        'BANCO EXEMPLO S A  7,00%',
        'Total  1.000,00  1.000,00',
        'Debênture', 'Produto  Taxa de', 'Vencimento  Quantidade  Preço  Saldo líquido  Saldo bruto  Atualização', 'Emissor  aplicação',
        'Debênture  IPCA +',
        '15/08/32  1,00  1.200,0000  1.200,00  1.200,00  29/09/26',
        'EMPRESA ALFA S.A.  7,50%',
        'Debênture',
        '15/12/35  15,00% a.a.  1,00  800,0000  800,00  800,00  29/09/26',
        'EMPRESA BETA S.A',
        'Total  2.000,00  2.000,00',
      ],
    },
    {
      number: 10,
      lines: [
        ...header('Fundos de Investimento', 'BTG Investimentos'),
        'Fundos de Investimento', 'Quantidade de', 'Produto  Liquidez  Preço  Saldo bruto  Atualização', 'cotas',
        'FUNDO MM EXEMPLO FICFIM  D+30  2,00  1.000,00  2.000,00  29/09/26',
        'Total  2.000,00',
      ],
    },
    {
      number: 11,
      lines: [
        ...header('Renda Variável', 'BTG Investimentos'),
        'Fundos Imobiliários', 'Ação  Quantidade  Preço  Saldo bruto  Atualização',
        'ABCD11  10,00  100,00  1.000,00  29/09/26',
        'Total  1.000,00',
        'Ações', 'Ação  Quantidade  Preço  Saldo bruto  Atualização',
        'EFGH3  100,00  15,00  1.500,00  29/09/26',
        'Total  1.500,00',
      ],
    },
  ],
});
