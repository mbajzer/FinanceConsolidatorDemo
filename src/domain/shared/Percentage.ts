import { type Decimal, type DecimalInput, dec, HUNDRED } from './decimal.js';
import { DomainError } from './errors.js';

/**
 * Percentual em pontos (0–100), igual à convenção do banco (`numeric(7,4)`).
 * Use `toFraction()` para multiplicar valores.
 */
export class Percentage {
  private constructor(readonly points: Decimal) {}

  static of(points: DecimalInput): Percentage {
    const value = dec(points);
    if (value.isNegative() || value.gt(HUNDRED)) {
      throw new DomainError('INVALID_PERCENTAGE', `Percentual fora de [0,100]: ${value.toString()}`);
    }
    return new Percentage(value);
  }

  static fromFraction(fraction: DecimalInput): Percentage {
    return Percentage.of(dec(fraction).times(HUNDRED));
  }

  toFraction(): Decimal {
    return this.points.dividedBy(HUNDRED);
  }

  toString(): string {
    return `${this.points.toFixed(2)}%`;
  }
}
