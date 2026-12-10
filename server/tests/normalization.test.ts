import { describe, expect, it } from 'vitest';
import {
  compareNormalized,
  normalizeValue,
  parseDate,
  parseMoney,
  toCanonicalKey,
} from '../src/analysis/normalization.js';

describe('toCanonicalKey', () => {
  it.each([
    ['Annual revenue', 'revenue'],
    ['Turnover', 'revenue'],
    ['Registered office address', 'address'],
    ['Licence holder', 'person_name'],
    ['Licence No', 'licence_number'],
    ['Email address', 'email'],
    ['Company registered address', 'address'],
  ])('%s -> %s', (label, expected) => {
    expect(toCanonicalKey(label).canonicalKey).toBe(expected);
  });

  it('keeps parenthetical qualifiers distinct', () => {
    expect(toCanonicalKey('Revenue (FY2024)').canonicalKey).toBe('revenue:fy2024');
  });

  it('slugs unknown labels', () => {
    expect(toCanonicalKey('Favourite colour')).toMatchObject({ canonicalKey: 'favourite_colour', known: false });
  });
});

describe('value parsing', () => {
  it('parses day-first and textual dates to ISO', () => {
    expect(parseDate('30/06/2026')).toBe('2026-06-30');
    expect(parseDate('30 June 2026')).toBe('2026-06-30');
    expect(parseDate('June 30th, 2026')).toBe('2026-06-30');
    expect(parseDate('2026-06-30')).toBe('2026-06-30');
    expect(parseDate('31/02/2026')).toBeNull();
  });

  it('parses money in different notations', () => {
    expect(parseMoney('£1,250,000')).toEqual({ amount: 1_250_000, currency: 'GBP' });
    expect(parseMoney('GBP 1.25m')).toEqual({ amount: 1_250_000, currency: 'GBP' });
    expect(parseMoney('(12,500)')).toEqual({ amount: -12_500, currency: null });
  });

  it('treats equivalent values as equal after normalisation', () => {
    const a = normalizeValue('revenue', 'financial', '£1,185,000');
    const b = normalizeValue('revenue', 'financial', 'GBP 1,185,000.00');
    expect(compareNormalized('revenue', a, b)).toBe('equal');

    const c = normalizeValue('company_name', 'organisation', 'Mercer Logistics Limited');
    const d = normalizeValue('company_name', 'organisation', 'Mercer Logistics Ltd.');
    expect(c).toBe(d);
  });

  it('distinguishes partial name matches from conflicts', () => {
    const full = normalizeValue('person_name', 'identity', 'Mr Jonathan Q. Mercer');
    const short = normalizeValue('person_name', 'identity', 'Jonathan Mercer');
    const typo = normalizeValue('person_name', 'identity', 'Jonathon Mercer');
    expect(compareNormalized('person_name', full, short)).toBe('partial');
    expect(compareNormalized('person_name', full, typo)).toBe('different');
  });

  it('normalises identifiers ignoring punctuation and case', () => {
    expect(normalizeValue('licence_number', 'licence', 'tl-2024-55871')).toBe('TL202455871');
  });
});
