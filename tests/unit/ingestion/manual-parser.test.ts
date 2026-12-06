import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ParsedStatementSchema, toSourceFile } from '../../../src/application/ingestion/index.js';
import { CsvExtractor, parseCsv } from '../../../src/infrastructure/extraction/CsvExtractor.js';
import { createDefaultParserRegistry } from '../../../src/infrastructure/parsers/index.js';
import { ManualPositionsParser } from '../../../src/infrastructure/parsers/manual/ManualPositionsParser.js';

const HEADER = readFileSync('templates/posicoes-manuais.csv', 'utf8').split(/\r?\n/)[0] as string;
const csv = async (...rows: string[]) =>
  new CsvExtractor().extract(toSourceFile('manual.csv', new TextEncoder().encode([HEADER, ...rows].join('\r\n'))));
const parser = new ManualPositionsParser();
const parse = async (...rows: string[]) => ParsedStatementSchema.parse(parser.parse(await csv(...rows)));

describe('CsvExtractor', () => {
  it('detecta ";" e respeita aspas com separador e aspas escapadas', () => {
    expect(parseCsv('a;"b;c";"d ""e"""\r\n1;;3', ';')).toEqual([['a', 'b;c', 'd "e"'], ['1', null, '3']]);
  });

  it('aceita Windows-1252 (CSV salvo pelo Excel em português)', async () => {
    const latin1 = Uint8Array.from([0x69, 0x6e, 0x73, 0x74, 0x69, 0x74, 0x75, 0x69, 0xe7, 0xe3, 0x6f]); // "instituição"
    const doc = await new CsvExtractor().extract(toSourceFile('x.csv', latin1));
    expect(doc.sheets[0]?.rows[0]).toEqual(['instituição']);
  });
});

describe('ManualPositionsParser', () => {
  it('o modelo versionado é reconhecido e, só com exemplos (#), não importa nada', async () => {
    const doc = await new CsvExtractor().extract(toSourceFile('t.csv', readFileSync('templates/posicoes-manuais.csv')));
    expect(createDefaultParserRegistry().resolve(doc).key).toBe('manual.posicoes');
    const parsed = parser.parse(doc);
    expect(parsed.positions).toEqual([]);
    expect(parsed.warnings).toEqual(['Nenhuma posição preenchida']);
  });

  it('fundo: custo derivado de bruto − rendimento; liquidez em dias', async () => {
    const parsed = await parse('Banco X;09/10/2026;PF;FUNDO;Fundo RF Exemplo;;;;10.000,00;;2.500,00;;;1;;;;;');
    expect(parsed).toMatchObject({ institution: { name: 'Banco X' }, account: { holderType: 'PF' }, referenceDate: '2026-10-09', warnings: [] });
    expect(parsed.positions[0]).toMatchObject({ assetType: 'FUND', grossValue: '10000', costBasis: '7500', liquidityDays: 1 });
  });

  it('cripto: valor por quantidade × preço quando o bruto não é informado', async () => {
    const parsed = await parse('Exchange X;12/10/2026;;CRIPTO;Bitcoin;btc;0,05;400.000,00;;;;;;0;;;;;');
    expect(parsed.positions[0]).toMatchObject({ assetType: 'CRYPTO', ticker: 'BTC', quantity: '0.05', grossValue: '20000' });
    expect(parsed.notes).toEqual(expect.arrayContaining([expect.stringMatching(/calculado = quantidade × preço/)]));
  });

  it('renda fixa: taxa, emissor, vencimento, isenção pelo tipo; CAIXA vira saldo', async () => {
    const parsed = await parse(
      'Banco X;30/09/2026;PF;LCA;LCA Banco X;;;;5.200,00;5.000,00;;;;0;;Banco X;95% CDI;10/01/2028;',
      'Banco X;30/09/2026;PF;CAIXA;Saldo em conta;;;;300,00;;;;;;;;;;',
    );
    expect(parsed.positions).toHaveLength(1);
    expect(parsed.positions[0]?.fixedIncome).toEqual({
      issuer: 'Banco X', indexer: 'CDI', rateType: 'PCT_OF_INDEX', rate: '95', maturityDate: '2028-01-10', taxExempt: true,
    });
    expect(parsed.cashBalance).toBe('300');
  });

  it('valida campos e contrato de um arquivo por instituição/data', async () => {
    const parsed = await parse(
      ';30/09/2026;;FUNDO;Sem instituição;;;;100,00;;;;;;;;;;',
      'Banco Y;31/09/2026;XX;FUNDO;Data inválida;;;;100,00;;;;;;;;;;',
      'Banco Z;30/09/2026;;IMOVEL;Tipo inválido;;;;100,00;;;;;;;;;;',
      'Banco Z;30/09/2026;;FUNDO;Sem valor;;;;;;;;;;;;;;',
    );
    expect(parsed.warnings).toEqual(expect.arrayContaining([
      'Linha 2: "instituicao" não preenchida',
      'Linha 3: "data_posicao" ausente ou inválida (use dd/mm/aaaa)',
      'Linha 3: titular "XX" inválido (PF ou PJ)',
      expect.stringMatching(/^Linha 4: tipo "IMOVEL" desconhecido/),
      expect.stringMatching(/^Linha 5 \(Sem valor\): informe "valor_bruto"/),
      expect.stringMatching(/^Mais de uma instituição no arquivo/),
    ]));
  });
});
