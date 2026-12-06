import { describe, expect, it } from 'vitest';
import { solveBoxedLeastSquares } from '../../../src/domain/recommendation/optimizer/boxedLeastSquares.js';

/**
 * Uma dimensão, buckets A/B/C com alvos 50/30/20% e valores atuais 60/30/10 (total 100).
 * Monta o problema em frações do patrimônio pós-aporte e devolve os aportes em R$.
 */
function waterFill(contribution: number): number[] {
  const values = [60, 30, 10];
  const targets = [0.5, 0.3, 0.2];
  const after = 100 + contribution;
  const s = contribution / after;
  const y = solveBoxedLeastSquares({
    rows: values.map((v, i) => ({ offset: v / after - (targets[i] as number), weight: 1, vars: [i] })),
    lower: [0, 0, 0],
    upper: [s, s, s],
    sum: s,
  });
  return y.map((v) => Math.round(v * after * 100) / 100);
}

describe('solveBoxedLeastSquares', () => {
  it('aporte que cobre exatamente os déficits: zera todos os desvios', () => {
    // pós-aporte 150 → alvos 75/45/30 → déficits 15/15/20
    expect(waterFill(50)).toEqual([15, 15, 20]);
  });

  it('bucket acima do alvo não recebe nada (só compras)', () => {
    // pós-aporte 120 → alvos 60/36/24 → A no alvo; déficits B=6, C=14
    expect(waterFill(20)).toEqual([0, 6, 14]);
  });

  it('aporte insuficiente: nivela os déficits (water-filling)', () => {
    // pós-aporte 110 → alvos 55/33/22; déficits B=3, C=12 > 10 → C recebe até nivelar com B: 0,5 / 9,5
    expect(waterFill(10)).toEqual([0, 0.5, 9.5]);
  });

  it('aporte maior que os déficits: excedente pró-rata aos alvos', () => {
    // pós-aporte 200 → alvos 100/60/40 → déficits 40/30/30 = 100 (todo o aporte)
    expect(waterFill(100)).toEqual([40, 30, 30]);
  });

  it('duas dimensões: uma compra afeta as duas e o ótimo equilibra ambas', () => {
    // Células: c0 = (Pós, Liquidez), c1 = (Inflação, Proteção), c2 = (Pós, Proteção).
    // Dim 1 (indexador): Pós = c0+c2, Inflação = c1. Dim 2 (estratégia): Liquidez = c0, Proteção = c1+c2.
    // Atual (total 100): c0=50, c1=50, c2=0. Alvos: Pós 50 / Inflação 50; Liquidez 20 / Proteção 80.
    // Sem aporte (rebalanceamento, s=0): mover 30 de c0 para c2 atinge os dois alvos.
    const y = solveBoxedLeastSquares({
      rows: [
        { offset: 0.5 - 0.5, weight: 1, vars: [0, 2] }, // Pós
        { offset: 0.5 - 0.5, weight: 1, vars: [1] }, // Inflação
        { offset: 0.5 - 0.2, weight: 1, vars: [0] }, // Liquidez
        { offset: 0.5 - 0.8, weight: 1, vars: [1, 2] }, // Proteção
      ],
      lower: [-0.5, -0.5, 0],
      upper: [1, 1, 1],
      sum: 0,
    });
    expect(y.map((v) => Math.round(v * 1000) / 10)).toEqual([-30, 0, 30]);
  });

  it('respeita limites: venda limitada ao vendável', () => {
    const y = solveBoxedLeastSquares({
      rows: [{ offset: 0.3, weight: 1, vars: [0] }, { offset: -0.3, weight: 1, vars: [1] }],
      lower: [-0.1, 0], // só 10% vendável em c0
      upper: [1, 1],
      sum: 0,
    });
    expect(y.map((v) => Math.round(v * 1000) / 1000)).toEqual([-0.1, 0.1]);
  });
});
