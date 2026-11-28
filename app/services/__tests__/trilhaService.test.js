const { normalizeForComparison } = require('../../utils/trilhaHelpers');

describe('normalizeForComparison', () => {
  test('converte numero para letra correspondente (1 -> a)', () => {
    expect(normalizeForComparison('1')).toBe('a');
    expect(normalizeForComparison('2')).toBe('b');
    expect(normalizeForComparison('3')).toBe('c');
    expect(normalizeForComparison('4')).toBe('d');
  });

  test('mantem letras como estao', () => {
    expect(normalizeForComparison('A')).toBe('a');
    expect(normalizeForComparison('B')).toBe('b');
    expect(normalizeForComparison('c')).toBe('c');
  });

  test('mantem texto como esta', () => {
    expect(normalizeForComparison('27 reais')).toBe('27 reais');
    expect(normalizeForComparison('Pikachu')).toBe('pikachu');
  });

  test('trata valores nao numericos como texto', () => {
    expect(normalizeForComparison('0')).toBe('`');
    expect(normalizeForComparison('')).toBe('');
    expect(normalizeForComparison(null)).toBe('');
    expect(normalizeForComparison(undefined)).toBe('');
  });
});
