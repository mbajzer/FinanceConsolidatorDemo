import { describe, expect, it } from 'vitest';
import {
  parseBrDate, parseBrDecimal, parseBrLongDate, parseBrShortDate, parseIndexer, parsePlainDecimal, parseRateExpression,
} from '../../../src/infrastructure/parsers/shared/br-format.js';
import { maskAccountRef } from '../../../src/infrastructure/parsers/generic/GenericLayoutParser.js';

describe('formatos brasileiros', () => {
  it.each([
    ['R$ 1.234,56', '1234.56'],
    ['1.879.617,28', '1879617.28'],
    ['-1.234,56', '-1234.56'],
    ['R$ -10,00', '-10'],
    ['(500,00)', '-500'],
    ['110,00%', '110'],
    ['1.234', '1234'],
    ['0,00', '0'],
  ])('parseBrDecimal(%s) = %s', (raw, expected) => {
    expect(parseBrDecimal(raw)).toBe(expected);
  });

  it('parseBrDecimal ignora vazios', () => {
    expect(parseBrDecimal('')).toBeUndefined();
    expect(parseBrDecimal('-')).toBeUndefined();
    expect(parseBrDecimal('abc')).toBeUndefined();
  });

  it('parseBrDate valida a data', () => {
    expect(parseBrDate('17/04/2024')).toBe('2024-04-17');
    expect(parseBrDate('31/02/2024')).toBeUndefined();
    expect(parseBrDate('2024-04-17')).toBeUndefined();
  });

  it.each([
    ['100% do CDI', 'CDI'],
    ['Pós', 'CDI'],
    ['IPCA +', 'IPCA'],
    ['Pré', 'PRE'],
    ['Selic', 'SELIC'],
  ])('parseIndexer(%s) = %s', (raw, expected) => {
    expect(parseIndexer(raw)).toBe(expected);
  });

  it.each([
    ['100% do CDI', 'CDI', 'PCT_OF_INDEX', '100'],
    ['110,5% CDI', 'CDI', 'PCT_OF_INDEX', '110.5'],
    ['100% da Selic', 'SELIC', 'PCT_OF_INDEX', '100'],
    ['CDI + 1,50%', 'CDI', 'INDEX_PLUS_SPREAD', '1.5'],
    ['IPCA + 6,00%', 'IPCA', 'INDEX_PLUS_SPREAD', '6'],
    ['12,50% a.a.', 'PRE', 'FIXED', '12.5'],
    ['Pré 15,5%', 'PRE', 'FIXED', '15.5'],
  ])('parseRateExpression(%s) = %s %s %s', (raw, indexer, rateType, rate) => {
    expect(parseRateExpression(raw)).toEqual({ indexer, rateType, rate });
  });

  it('parseRateExpression não inventa taxa', () => {
    expect(parseRateExpression('A definir')).toBeUndefined();
    expect(parseRateExpression('')).toBeUndefined();
  });

  it('datas curtas, por extenso e decimais sem milhar', () => {
    expect(parseBrShortDate('20/01/27')).toBe('2027-01-20');
    expect(parseBrShortDate('15/12/35')).toBe('2035-12-15');
    expect(parseBrShortDate('20/01/2027')).toBe('2027-01-20');
    expect(parseBrLongDate('29 de Setembro de 2026')).toBe('2026-09-29');
    expect(parseBrLongDate('1 de março de 2026')).toBe('2026-03-01');
    expect(parseBrLongDate('29 de Smarch de 2026')).toBeUndefined();
    expect(parsePlainDecimal('110.00')).toBe('110');
    expect(parsePlainDecimal('8,58')).toBe('8.58');
    expect(parsePlainDecimal('1.234,56')).toBeUndefined();
  });

  it('mascara número de conta', () => {
    expect(maskAccountRef('******295')).toBe('******295');
    expect(maskAccountRef('271383003')).toBe('******003');
    expect(maskAccountRef('12-3')).toBe('123');
  });
});
