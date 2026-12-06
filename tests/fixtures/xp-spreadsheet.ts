import type { Cell, SpreadsheetDocument } from '../../src/application/ingestion/index.js';

/**
 * Réplica ANONIMIZADA da aba "Sua carteira" da XP, como o XlsxExtractor produz:
 * valores como texto pt-BR, título de seção com total na coluna G, cabeçalho por
 * subcategoria ("x% | Categoria") e o bloco de proventos com outro título "Ações".
 * Totais fecham: seções 25.000 + proventos 100 = investido 25.100; + caixa 900 = 26.000.
 */
const section = (title: string, total: string): Cell[] => [title, null, null, null, null, null, total];

export interface XpFixtureOptions {
  readonly fundsTotal?: string;
  readonly extraRows?: readonly Cell[][];
}

export const xpSpreadsheet = (o: XpFixtureOptions = {}): SpreadsheetDocument => ({
  format: 'spreadsheet',
  sheets: [
    {
      name: 'Sua carteira',
      rows: [
        [null, null, null, null, null, 'Conta: 1234567 | 30/09/2026, 10:00'],
        [],
        ['Fulano, este é o seu patrimônio', 'Total investido', 'Saldo Disponível', 'Saldo projetado', null, 'Código do Assessor', 'Nome do assessor'],
        ['R$ 26.000,00', 'R$ 25.100,00', 'R$ 900,00', 'R$ 900,00', null, 'A00000', 'Assessor Exemplo'],
        [],
        section('Previdência Privada', 'R$ 3.000,00'),
        [],
        ['100% | Pós-Fixado', null, null, 'Saldo', '% Alocação', 'Rendimento bruto', 'Valor aplicado'],
        ['Previdência Exemplo FIRF', null, null, 'R$ 3.000,00', '11,95%', 'R$ 500,00', 'R$ 2.500,00'],
        [],
        section('Fundos de Investimentos', o.fundsTotal ?? 'R$ 5.000,00'),
        [],
        ['20% | Multimercados', null, null, 'Saldo', '% Alocação', 'Valor aplicado', 'Saldo líquido'],
        ['Fundo Macro Exemplo FIC FIM', null, null, 'R$ 5.000,00', '19,92%', 'R$ 4.000,00', 'R$ 4.850,00'],
        ...(o.extraRows ?? []),
        [],
        section('Ações', 'R$ 4.000,00'),
        [],
        ['16% | Renda Variável Brasil', 'Saldo', '% Alocação', 'Rentabilidade', 'Preço médio', 'Último preço (R$)', 'Qtd. total'],
        ['PETR4', 'R$ 3.000,00', '11,95%', '50%', 'R$ 20,00', 'R$ 30,00', '100'],
        ['ABCD3', 'R$ 1.000,00', '3,98%', '-', 'Indefinido', 'R$ 10,00', '100'],
        [],
        section('Renda Fixa', 'R$ 3.000,00'),
        [],
        ['12% | Pós-Fixado', 'Saldo a mercado', '% Alocação', 'Valor aplicado', 'Valor aplicado original', 'Rentabilidade a mercado',
          'Data aplicação', 'Data vencimento', 'Quantidade', 'Preço Unitário', 'IR', 'IOF', 'Saldo líquido'],
        ['CDB BANCO EXEMPLO - JAN/2028', 'R$ 3.000,00', '11,95%', 'R$ 2.500,00', 'R$ 2.500,00', '105,00% CDI',
          '10/01/2025', '10/01/2028', '3', 'R$ 1.000,00', 'R$ 90,00', 'R$ 0,00', 'R$ 2.910,00'],
        [],
        section('Tesouro Direto', 'R$ 10.000,00'),
        [],
        ['24% | Pós-Fixado', 'Saldo', '% Alocação', 'Valor aplicado', 'Quantidade', 'Disponível', 'Vencimento'],
        ['LFT mar/2029', 'R$ 6.000,00', '23,9%', 'R$ 5.000,00', '0,35', '0,35', '01/03/2029'],
        [],
        ['16% | Inflação', 'Saldo', '% Alocação', 'Valor aplicado', 'Quantidade', 'Disponível', 'Vencimento'],
        ['NTNB PRINC ago/2040', 'R$ 4.000,00', '15,9%', 'R$ 3.500,00', '2,5', '2', '15/08/2040'],
        [],
        ['Dividendos, proventos e outras distribuições'],
        [],
        ['Proventos'],
        [],
        section('Ações', 'R$ 100,00'),
        [],
        ['0,4% | Renda Variável Brasil', 'Provisionado', '% Alocação', 'Valor provisionado bruto', 'Valor provisionado líquido', 'Evento', 'Previsão pagamento'],
        ['PETR4', '100', '0,2%', 'R$ 60,00', 'R$ 60,00', 'DIVIDENDO', '15/12/2026'],
        ['PETR4', '100', '0,2%', 'R$ 40,00', 'R$ 34,00', 'JUROS SOBRE CAPITAL PROPRIO', '15/12/2026'],
        [],
        ['Custódia Remunerada'],
      ],
    },
  ],
});
