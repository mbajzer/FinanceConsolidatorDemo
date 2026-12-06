import { type Currency, BRL } from './Currency.js';
import { type Decimal, type DecimalInput, dec, ZERO } from './decimal.js';
import { DomainError } from './errors.js';

/** Value object imutável. Mantém precisão total; arredonde só na apresentação/persistência. */
export class Money {
  private constructor(
    readonly amount: Decimal,
    readonly currency: Currency,
  ) {}

  static of(amount: DecimalInput, currency: Currency = BRL): Money {
    return new Money(dec(amount), currency);
  }

  static zero(currency: Currency = BRL): Money {
    return new Money(ZERO, currency);
  }

  static sum(values: readonly Money[], currency: Currency = BRL): Money {
    return values.reduce((acc, v) => acc.plus(v), Money.zero(currency));
  }

  plus(other: Money): Money {
    this.assertSameCurrency(other);
    return new Money(this.amount.plus(other.amount), this.currency);
  }

  minus(other: Money): Money {
    this.assertSameCurrency(other);
    return new Money(this.amount.minus(other.amount), this.currency);
  }

  times(factor: DecimalInput): Money {
    return new Money(this.amount.times(factor), this.currency);
  }

  dividedBy(divisor: DecimalInput): Money {
    return new Money(this.amount.dividedBy(divisor), this.currency);
  }

  /** this / other como fração (ex.: peso de uma posição no total). */
  ratioTo(other: Money): Decimal {
    this.assertSameCurrency(other);
    return other.amount.isZero() ? ZERO : this.amount.dividedBy(other.amount);
  }

  /** Converte usando `rate` = unidades de `target` por 1 unidade de `this.currency`. */
  convert(target: Currency, rate: DecimalInput): Money {
    return target === this.currency ? this : new Money(this.amount.times(rate), target);
  }

  max(other: Money): Money {
    this.assertSameCurrency(other);
    return this.amount.gte(other.amount) ? this : other;
  }

  min(other: Money): Money {
    this.assertSameCurrency(other);
    return this.amount.lte(other.amount) ? this : other;
  }

  isZero(): boolean {
    return this.amount.isZero();
  }

  isNegative(): boolean {
    return this.amount.isNegative() && !this.amount.isZero();
  }

  isPositive(): boolean {
    return this.amount.gt(0);
  }

  compare(other: Money): -1 | 0 | 1 {
    this.assertSameCurrency(other);
    return this.amount.comparedTo(other.amount) as -1 | 0 | 1;
  }

  /** Arredonda para centavos (ROUND_HALF_EVEN). */
  toCents(): Money {
    return new Money(this.amount.toDecimalPlaces(2), this.currency);
  }

  equals(other: Money): boolean {
    return this.currency === other.currency && this.amount.equals(other.amount);
  }

  toString(): string {
    return `${this.currency} ${this.amount.toFixed(2)}`;
  }

  private assertSameCurrency(other: Money): void {
    if (other.currency !== this.currency) {
      throw new DomainError(
        'CURRENCY_MISMATCH',
        `Operação entre moedas diferentes: ${this.currency} x ${other.currency}`,
      );
    }
  }
}
