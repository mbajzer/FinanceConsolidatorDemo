import { describe, expect, it } from 'vitest';
import { TargetAllocation } from '../../../src/domain/goal/index.js';
import { buildAllocationView } from '../../../src/domain/portfolio/index.js';
import { computeGaps } from '../../../src/domain/recommendation/index.js';
import { Money, Percentage } from '../../../src/domain/shared/index.js';
import { bucket, position, snapshot } from '../../helpers/builders.js';

const rf = bucket('ASSET_CLASS', 'RF_BANCARIA');
const acoes = bucket('ASSET_CLASS', 'ACOES_BR');
const global = bucket('ASSET_CLASS', 'ETF_INTERNACIONAL');
const liquidez = bucket('STRATEGY', 'LIQUIDEZ');
const crescimento = bucket('STRATEGY', 'CRESCIMENTO');

const portfolio = snapshot([
  position('cdb-1', '60000', { ASSET_CLASS: rf, STRATEGY: liquidez }),
  position('cdb-2', '10000', { ASSET_CLASS: rf, STRATEGY: crescimento }),
  position('petr4', '30000', { ASSET_CLASS: acoes, STRATEGY: crescimento }),
  position('sem-classe', '0.00', {}),
]);

describe('buildAllocationView', () => {
  it('agrupa por classe e calcula pesos', () => {
    const view = buildAllocationView(portfolio, 'ASSET_CLASS');
    expect(view.total.toString()).toBe('BRL 100000.00');
    expect(view.slices.map((s) => [s.bucket.code, s.value.amount.toString(), s.weightPct.toString()])).toEqual([
      ['RF_BANCARIA', '70000', '70'],
      ['ACOES_BR', '30000', '30'],
    ]);
    expect(view.unclassifiedAssetIds).toEqual(['sem-classe']);
  });

  it('a mesma carteira gera outra visão em outra dimensão', () => {
    const view = buildAllocationView(portfolio, 'STRATEGY');
    expect(view.slices.map((s) => [s.bucket.code, s.weightPct.toString()])).toEqual([
      ['LIQUIDEZ', '60'],
      ['CRESCIMENTO', '40'],
    ]);
  });
});

describe('computeGaps', () => {
  const target = TargetAllocation.create(
    'ASSET_CLASS',
    [
      { bucket: rf, target: Percentage.of(50) },
      { bucket: acoes, target: Percentage.of(30) },
      { bucket: global, target: Percentage.of(20) },
    ],
    Percentage.of(5),
  );

  it('identifica buckets acima, dentro e abaixo da banda (inclusive sem posição)', () => {
    const gaps = computeGaps(buildAllocationView(portfolio, 'ASSET_CLASS'), target);
    const byCode = Object.fromEntries(gaps.map((g) => [g.bucket.code, g]));
    expect(byCode.RF_BANCARIA?.status).toBe('OVER');
    expect(byCode.RF_BANCARIA?.gapValue.amount.toString()).toBe('-20000');
    expect(byCode.ACOES_BR?.status).toBe('WITHIN');
    expect(byCode.ETF_INTERNACIONAL?.status).toBe('UNDER');
    expect(byCode.ETF_INTERNACIONAL?.gapValue.amount.toString()).toBe('20000');
  });

  it('mede os gaps contra o total pós-aporte quando informado', () => {
    const view = buildAllocationView(portfolio, 'ASSET_CLASS');
    const gaps = computeGaps(view, target, view.total.plus(Money.of(50000)));
    const global = gaps.find((g) => g.bucket.code === 'ETF_INTERNACIONAL');
    expect(global?.targetValue.amount.toString()).toBe('30000'); // 20% de 150k
  });
});
