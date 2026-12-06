import { describe, expect, it } from 'vitest';
import { TargetAllocation } from '../../../src/domain/goal/index.js';
import { DomainError, Percentage } from '../../../src/domain/shared/index.js';
import { bucket } from '../../helpers/builders.js';

const rf = bucket('ASSET_CLASS', 'RF_BANCARIA');
const acoes = bucket('ASSET_CLASS', 'ACOES_BR');
const fii = bucket('ASSET_CLASS', 'FII');

const entry = (b = rf, target: number | string = 50) => ({ bucket: b, target: Percentage.of(target) });

describe('TargetAllocation', () => {
  it('aceita alvos que somam 100%', () => {
    const t = TargetAllocation.create('ASSET_CLASS', [entry(rf, 50), entry(acoes, '33.33'), entry(fii, '16.67')]);
    expect(t.targetFor(acoes.id).toString()).toBe('33.33');
  });

  it('rejeita soma diferente de 100%', () => {
    expect(() => TargetAllocation.create('ASSET_CLASS', [entry(rf, 50), entry(acoes, 40)])).toThrow(
      expect.objectContaining({ code: 'TARGET_SUM_NOT_100' }),
    );
  });

  it('rejeita bucket de outra dimensão e bucket repetido', () => {
    const liquidez = bucket('STRATEGY', 'LIQUIDEZ');
    expect(() => TargetAllocation.create('ASSET_CLASS', [entry(rf, 50), entry(liquidez, 50)])).toThrow(DomainError);
    expect(() => TargetAllocation.create('ASSET_CLASS', [entry(rf, 50), entry(rf, 50)])).toThrow(DomainError);
  });

  it('banda padrão = alvo ± tolerância, limitada a [0,100]; banda explícita prevalece', () => {
    const t = TargetAllocation.create(
      'ASSET_CLASS',
      [entry(rf, 97), { bucket: acoes, target: Percentage.of(3), min: Percentage.of(1), max: Percentage.of(4) }],
      Percentage.of(5),
    );
    expect(t.bandFor(rf.id)).toEqual({ min: expect.anything(), max: expect.anything() });
    expect(t.bandFor(rf.id).min.toString()).toBe('92');
    expect(t.bandFor(rf.id).max.toString()).toBe('100');
    expect(t.bandFor(acoes.id).min.toString()).toBe('1');
    expect(t.bandFor(acoes.id).max.toString()).toBe('4');
    // Bucket fora do alvo: alvo 0, banda [0, 5]
    expect(t.targetFor(fii.id).isZero()).toBe(true);
    expect(t.bandFor(fii.id).max.toString()).toBe('5');
  });
});
