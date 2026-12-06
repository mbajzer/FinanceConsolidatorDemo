import type { TextDocument } from '../../src/application/ingestion/index.js';

/**
 * Réplica ANONIMIZADA do "Extrato Consolidado em Investimentos" do Daycoval, como o
 * PdfTextExtractor produz. Mantém as armadilhas do original: taxa com ponto decimal,
 * "Pós" ambíguo, emitente quebrado em 3 linhas, linhas "**" (curva) e o cabeçalho
 * de fundos fora de ordem. Pessoa, documento e valores são fictícios (CPF de teste).
 */
const pageHeader = ['Impressão realizada em 01/10/2026 às 10:00:00', 'EXTRATO CONSOLIDADO', 'EM INVESTIMENTOS'];
const tableHeader = [
  'Classe  Data  Liquidez  Data  Valor',
  'Emitente  Indexador  Perc./Taxa  Valor Bruto  IOF  IR  Valor Líquido',
  'Papel  Aplicação  Após  Vencimento  Aplicado',
];

export interface DaycovalFixtureOptions {
  readonly holderDoc?: string;
  readonly extraPage1Rows?: readonly string[];
  readonly netTotal?: string;
}

export const daycovalStatement = (o: DaycovalFixtureOptions = {}): TextDocument => ({
  format: 'text',
  origin: 'pdf',
  pages: [
    {
      number: 1,
      lines: [
        ...pageHeader,
        `NOME:  FULANO DE TAL  CPF/CNPJ:  ${o.holderDoc ?? '111.444.777-35'}`,
        'ENDEREÇO: RUA EXEMPLO 100  CIDADE:  CIDADE EXEMPLO',
        'POSIÇÃO RENDA FIXA - 30/09/2026',
        '(**) Valores com marcação na curva.',
        ...tableHeader,
        'BANCO EXEMPLO S/A  CDB  Pós  110.00  01/02/2024  02/02/2024  01/02/2027  10.000,00  12.000,00  0,00  350,00  11.650,00',
        'BANCO EXEMPLO S/A  CDB  Pré  14.50  10/03/2025  10/03/2028  10/03/2028  5.000,00  5.600,00  0,00  105,00  5.495,00',
        'BANCO TERCEIRO S A  CDB  Pós  8.50  15/05/2025  15/05/2027  15/05/2027  4.000,00  4.400,00  0,00  80,00  4.320,00',
        ...(o.extraPage1Rows ?? []),
        'TOTAL PAPEL CDB  19.000,00  22.000,00  0,00  535,00  21.465,00',
        'EMPRESA ALFA S A  CRA*  Pós  7.50  01/12/2025  01/12/2032  01/12/2032  3.000,00  3.150,00  0,00  0,00  3.150,00',
        'TOTAL PAPEL CRA  3.000,00  3.150,00  0,00  0,00  3.150,00',
        'BANCO DAYCOVAL - Todos os direitos reservados',
        '1 de 3',
      ],
    },
    {
      number: 2,
      lines: [
        ...pageHeader,
        ...tableHeader,
        'EMPRESA BETA S A  CRI*  Pré  13.00  01/11/2025  01/11/2028  01/11/2028  2.000,00  2.050,00  0,00  0,00  2.050,00',
        '**  2.000,00  2.100,00  0,00  0,00  2.100,00',
        'TOTAL PAPEL CRI  2.000,00  2.050,00  0,00  0,00  2.050,00',
        '**  2.000,00  2.100,00  0,00  0,00  2.100,00',
        'INDUSTRIA GAMA DO',
        'DEB*  Pós  9.00  03/11/2025  15/08/2027  15/08/2027  1.000,00  1.040,00  0,00  0,00  1.040,00',
        'VALE S',
        '**  1.000,00  1.035,00  0,00  0,00  1.035,00',
        'TOTAL PAPEL DEB  1.000,00  1.040,00  0,00  0,00  1.040,00',
        '**  1.000,00  1.035,00  0,00  0,00  1.035,00',
        'BANCO EXEMPLO S/A  LCA  Pós  95.00  06/09/2024  06/06/2025  06/09/2027  6.000,00  7.000,00  0,00  0,00  7.000,00',
        'TOTAL PAPEL LCA  6.000,00  7.000,00  0,00  0,00  7.000,00',
        'TOTAL CLASSE PAPEL  31.000,00  35.240,00  0,00  535,00  34.705,00',
        '**  31.000,00  35.285,00  0,00  535,00  34.750,00',
        'POSIÇÃO FUNDOS DE INVESTIMENTO - 30/09/2026',
        'Dt.Últ.  Valor  Valor  Valor  Valor',
        'Fundo  Conta  Qtd. Cotas  Valor Cota  Valor Líquido',
        'Cota  Aplicado  Bruto  Rendimento  Tributos',
        'FUNDO EXEMPLO FMP  0001112223  25/09/2026  1.000,0000000  1.000,00  2,50000000  2.500,00  1.500,00  225,00  2.275,00',
        'Saldo Final  2.500,00  1.500,00  225,00  2.275,00',
      ],
    },
    {
      number: 3,
      lines: [
        ...pageHeader,
        `Total da Carteira (Líquido)  R$ ${o.netTotal ?? '36.980,00'}`,
        '** R$ 37.025,00',
        'BANCO DAYCOVAL - Todos os direitos reservados',
        '3 de 3',
      ],
    },
  ],
});
