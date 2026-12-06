import type { TextDocument } from '../../src/application/ingestion/index.js';
import type { LayoutSpec } from '../../src/infrastructure/parsers/generic/GenericLayoutParser.js';

/**
 * Extrato FICTÍCIO ("Corretora Exemplo") no formato que o PdfTextExtractor produz:
 * colunas separadas por 2+ espaços. Nenhum dado real — os PDFs reais nunca entram nos testes.
 */
export const exampleStatement = (overrides: { total?: string } = {}): TextDocument => ({
  format: 'text',
  origin: 'pdf',
  pages: [
    {
      number: 1,
      lines: [
        'CORRETORA EXEMPLO S.A.',
        'EXTRATO DE POSIÇÃO CONSOLIDADA',
        'Conta: 00123456  Posição em: 30/09/2026',
        `Patrimônio total: R$ ${overrides.total ?? '61.634,56'}`,
        'RENDA FIXA',
        'Produto  Aplicação  Vencimento  Indexador  Taxa  Aplicado  Bruto  IR/IOF  Líquido',
        'CDB BANCO ALFA  17/04/2024  19/04/2027  CDI  110,00  R$ 10.000,00  R$ 12.500,00  R$ 300,00  R$ 12.200,00',
        'LCA BANCO BETA  01/02/2025  01/02/2027  IPCA  6,50  R$ 5.000,00  R$ 5.734,56  R$ 0,00  R$ 5.734,56',
      ],
    },
    {
      number: 2,
      lines: [
        'AÇÕES',
        'Ticker  Nome  Quantidade  Preço  Valor',
        'PETR4  PETROBRAS PN  100  R$ 38,00  R$ 3.800,00',
        'ITSA4  ITAUSA PN  1.000  R$ 10,00  R$ 10.000,00',
        'FUNDOS IMOBILIÁRIOS',
        'HGLG11  CSHG LOGISTICA  200  R$ 148,00  R$ 29.600,00',
        'Documento gerado eletronicamente.',
      ],
    },
  ],
});

const money = String.raw`R\$ -?[\d.]+,\d{2}`;
const date = String.raw`\d{2}/\d{2}/\d{4}`;

/** Exemplo de como uma corretora "simples" é adicionada só com configuração. */
export const exampleLayout: LayoutSpec = {
  key: 'example.posicao',
  version: '1.0.0',
  institution: { name: 'Corretora Exemplo' },
  holderType: 'PF',
  detect: { all: [/corretora exemplo/, /extrato de posicao/], any: [/renda fixa/, /acoes/] },
  referenceDate: new RegExp(String.raw`Posição em:\s*(?<date>${date})`),
  accountRef: /Conta:\s*(?<ref>\d+)/,
  reportedTotal: new RegExp(String.raw`Patrimônio total:\s*(?<total>${money})`),
  sections: [
    { pattern: /^renda fixa$/, category: 'Renda Fixa', assetType: 'FIXED_INCOME' },
    { pattern: /^acoes$/, category: 'Ações', assetType: 'STOCK' },
    { pattern: /^fundos imobiliarios$/, category: 'FII', assetType: 'FII' },
  ],
  rows: [
    {
      sections: ['Renda Fixa'],
      pattern: new RegExp(
        String.raw`^(?<name>(?:CDB|LCA|LCI) (?<issuer>.+?))\s{2,}(?<issueDate>${date})\s{2,}(?<maturityDate>${date})` +
          String.raw`\s{2,}(?<indexer>\S+)\s{2,}(?<rate>[\d.,]+)\s{2,}(?<costBasis>${money})\s{2,}(?<grossValue>${money})` +
          String.raw`\s{2,}(?<taxEstimate>${money})\s{2,}(?<netValue>${money})$`,
      ),
    },
    {
      sections: ['Ações', 'FII'],
      pattern: new RegExp(
        String.raw`^(?<ticker>[A-Z]{4}\d{1,2})\s{2,}(?<name>.+?)\s{2,}(?<quantity>[\d.]+)\s{2,}(?<unitPrice>${money})\s{2,}(?<grossValue>${money})$`,
      ),
    },
  ],
};
