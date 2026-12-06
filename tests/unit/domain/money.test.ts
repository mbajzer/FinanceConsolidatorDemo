import { describe, expect, it } from 'vitest';
import { DomainError, Money, Percentage, USD } from '../../../src/domain/shared/index.js';

describe('Money', () => {
  it('soma sem erro de ponto flutuante', () => {
    expect(Money.of('0.1').plus(Money.of('0.2')).equals(Money.of('0.3'))).toBe(true);
  });

  it('arredonda centavos com ROUND_HALF_EVEN (bancário)', () => {
    expect(Money.of('2.345').toCents().amount.toFixed(2)).toBe('2.34');
    expect(Money.of('2.355').toCents().amount.toFixed(2)).toBe('2.36');
  });

  it('impede operação entre moedas diferentes', () => {
    expect(() => Money.of(1).plus(Money.of(1, USD))).toThrow(DomainError);
  });

  it('ratioTo retorna 0 quando o denominador é zero', () => {
    expect(Money.of(10).ratioTo(Money.zero()).isZero()).toBe(true);
  });

  it('converte moeda pela taxa', () => {
    const brl = Money.of(100, USD).convert(Money.zero().currency, '5.25');
    expect(brl.toString()).toBe('BRL 525.00');
  });
});

describe('Percentage', () => {
  it('rejeita valores fora de [0,100]', () => {
    expect(() => Percentage.of(-1)).toThrow(DomainError);
    expect(() => Percentage.of('100.01')).toThrow(DomainError);
    expect(Percentage.of(25).toFraction().toString()).toBe('0.25');
  });
});
