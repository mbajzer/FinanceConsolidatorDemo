import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { CvmFundRegistry } from '../../../src/infrastructure/market-data/CvmFundRegistry.js';

const HEADER = 'TP_FUNDO_CLASSE;CNPJ_FUNDO_CLASSE;DENOM_SOCIAL;DT_COMPTC;QT_DIA_RESGATE_COTAS;QT_DIA_PAGTO_RESGATE;INVEST_EXTERIOR';
const dir = mkdtempSync(join(tmpdir(), 'cvm-'));
// Arquivos da CVM vêm em Windows-1252.
const write = (year: number, rows: string[]) =>
  writeFileSync(join(dir, `extrato_fi_${year}.csv`), Buffer.from([HEADER, ...rows].join('\r\n'), 'latin1'));
write(2025, [
  'FI;11.111.111/0001-11;STUDIO 30 FIC DE FUNDO DE INVESTIMENTO FINANCEIRO EM AÇÕES - RESPONSABILIDADE LIMITADA;2025-07-03;30;2;S',
]);
write(2026, [
  'FI;11.111.111/0001-11;STUDIO 30 FIC DE FUNDO DE INVESTIMENTO FINANCEIRO EM AÇÕES - RESPONSABILIDADE LIMITADA;2026-03-01;30;3;S',
  'FI;22.222.222/0001-22;VERDE AM PATRIMONIO SELECAO MULTIMERCADO FIF;2026-01-10;29;1;N',
  'FI;33.333.333/0001-33;VERDE AM JADE MULTIMERCADO FIF;2026-01-10;30;0;N',
]);
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe('CvmFundRegistry', () => {
  const registry = CvmFundRegistry.load(dir);

  it('mantém o registro mais recente por CNPJ e soma conversão + pagamento', () => {
    expect(registry.size).toBe(3);
    expect(registry.byCnpj('11111111000111')).toMatchObject({ redemptionDays: 33, referenceDate: '2026-03-01', investsAbroad: true });
  });

  it('casamento por nome: ALTA só quando inequívoco; acentos do Windows-1252 preservados', () => {
    const studio = registry.bestMatchByName('Studio 30 FIC de FIF em Ações RL');
    expect(studio).toMatchObject({ confidence: 'ALTA', coverage: 1, fund: { redemptionDays: 33 } });
    expect(studio?.fund.name).toContain('AÇÕES');
    // "Verde AM X60" não existe no cadastro: candidatos parecidos, mas nunca ALTA.
    const verde = registry.bestMatchByName('Verde AM X60 Advisory FIC de FIF Multimercado RL');
    expect(verde?.confidence ?? 'BAIXA').toBe('BAIXA');
    expect(registry.bestMatchByName('Fundo Inexistente Qualquer')).toBeUndefined();
  });

  it('diretório ausente = cadastro vazio (sugestões desligadas, sem erro)', () => {
    expect(CvmFundRegistry.load(join(dir, 'nao-existe')).size).toBe(0);
  });
});
