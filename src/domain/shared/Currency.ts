import { DomainError } from './errors.js';

/** Código ISO 4217 (BRL, USD, EUR...). */
export type Currency = string & { readonly __brand: 'Currency' };

export const currency = (code: string): Currency => {
  const normalized = code.trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(normalized)) {
    throw new DomainError('INVALID_CURRENCY', `Moeda inválida: "${code}"`);
  }
  return normalized as Currency;
};

export const BRL = currency('BRL');
export const USD = currency('USD');
