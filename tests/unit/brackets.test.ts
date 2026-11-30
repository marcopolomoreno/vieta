import { describe, expect, it } from 'vitest';
import { bracketError } from '../../src/compat/brackets';

describe('bracketError', () => {
  it('aceita o que abre e fecha, ignorando strings, crases e comentários', () => {
    for (const s of ['', 'f(a[1], {b})', 'printf("%d)\\n", 1)', '`a(` + 1', 'x # (', 'proc(x) [x] end']) {
      expect(bracketError(s), s).toBeNull();
    }
  });

  it('diz quantos fechamentos faltam, o de dentro primeiro', () => {
    expect(bracketError('Int(exp(-x^2, x=0..1)')).toBe('Syntax error, missing 1 `)`');
    expect(bracketError('f(g(h(x')).toBe('Syntax error, missing 3 `)`');
    expect(bracketError('{[f((x')).toBe('Syntax error, missing 2 `)` and 1 `]` and 1 `}`');
  });

  it('diz quantos sobram', () => {
    expect(bracketError('(x+1))')).toBe('Syntax error, 1 extra `)`');
    expect(bracketError('x]])')).toBe('Syntax error, 2 extra `]` and 1 extra `)`');
  });

  it('pode faltar e sobrar na mesma instrução', () => {
    expect(bracketError('a) + (b')).toBe('Syntax error, missing 1 `)` and 1 extra `)`');
  });

  it('fechamento fora de ordem: aponta o que era esperado', () => {
    expect(bracketError('f([1, 2)')).toBe('Syntax error, `)` unexpected, expecting `]`');
    expect(bracketError('(a+b]')).toBe('Syntax error, `]` unexpected, expecting `)`');
  });
});
