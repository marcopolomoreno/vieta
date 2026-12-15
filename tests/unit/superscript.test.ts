import { describe, expect, it } from 'vitest';
import { findSuperscript, unsuperscript } from '../../src/worksheet/superscript';

describe('sobrescritos viram potências', () => {
  it('o caso do teclado ABNT2 no Linux: ^ e 2 compõem ²', () => {
    expect(unsuperscript('plot(sin(x²), x=-2..2)')).toBe('plot(sin(x^2), x=-2..2)');
    expect(unsuperscript('x³ + y⁴')).toBe('x^3 + y^4');
  });

  it('vários dígitos, expoente negativo e expoente com letra', () => {
    expect(unsuperscript('x¹²')).toBe('x^12');
    expect(unsuperscript('x⁻¹')).toBe('x^(-1)');
    expect(unsuperscript('xⁿ')).toBe('x^n');
    expect(unsuperscript('xⁿ⁺¹')).toBe('x^(n+1)');
    expect(unsuperscript('x⁽²⁾')).toBe('x^(2)');
  });

  it('um sobrescrito composto sozinho vale o que foi digitado: ^ e o caractere', () => {
    expect(unsuperscript('x⁽')).toBe('x^(');
    expect(unsuperscript('x⁻')).toBe('x^-');
    expect(unsuperscript('x⁻1')).toBe('x^-1');
    expect(unsuperscript('x⁽3*x-1)')).toBe('x^(3*x-1)');
  });

  it('deixa em paz o que não é código: texto entre aspas e comentários', () => {
    expect(unsuperscript('printf("área em m²")')).toBe('printf("área em m²")');
    expect(unsuperscript('x² # em m²')).toBe('x^2 # em m²');
    expect(unsuperscript('a² \n "m²" ; b³')).toBe('a^2 \n "m²" ; b^3');
  });

  it('o que não tem sobrescrito não muda', () => {
    expect(unsuperscript('int(x^2, x);')).toBe('int(x^2, x);');
    expect(findSuperscript('int(x^2, x);')).toBeNull();
  });

  it('diz onde está o trecho, para trocar sem perder o cursor nem o desfazer', () => {
    expect(findSuperscript('sin(x²)')).toEqual({ start: 5, end: 6, replacement: '^2' });
  });
});
