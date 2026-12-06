import { Decimal as DecimalJs } from 'decimal.js';

/**
 * Decimal isolado para o domínio: 34 dígitos significativos (IEEE 754 decimal128)
 * e arredondamento bancário. Nenhum cálculo financeiro usa `number`.
 */
export const Decimal = DecimalJs.clone({ precision: 34, rounding: DecimalJs.ROUND_HALF_EVEN });
export type Decimal = InstanceType<typeof Decimal>;
export type DecimalInput = Decimal | string | number;

export const dec = (value: DecimalInput): Decimal => new Decimal(value);
export const ZERO = dec(0);
export const HUNDRED = dec(100);

export const sum = (values: readonly Decimal[]): Decimal =>
  values.reduce<Decimal>((acc, v) => acc.plus(v), ZERO);
