import { describe, expect, it } from 'vitest';
import { assignedNames, declaredNames } from '../../src/compat/loaded';
import { preprocess } from '../../src/compat/preprocess';
import { SHIM_INDEX } from '../../src/compat/shims';
import { tokenize } from '../../src/compat/tokens';

const loaded = new Map([['P', 'calc_orthoP'], ['T', 'calc_orthoT']]);
const translate = (code: string) => preprocess(code, SHIM_INDEX, loaded);

describe('nomes ligados por with', () => {
  it('só as chamadas são traduzidas: a letra sozinha é do usuário', () => {
    expect(translate('T(2, x) + m*T + T[1] + T()')).toBe('calc_orthoT(2, x) + m*T + T[1] + T()');
    expect(translate('P(2, T(3, y))')).toBe('calc_orthoP(2, calc_orthoT(3, y))');
    expect(translate('"T(2, x)"')).toBe('"T(2, x)"');
  });

  it('sem with, nada muda', () => {
    expect(preprocess('P(2, x)')).toBe('P(2, x)');
  });

  it('pacote[nome] vale sem with', () => {
    expect(preprocess('orthopoly[P](2, x)')).toBe('calc_orthoP(2, x)');
    expect(preprocess('f := orthopoly[P]')).toBe('f := calc_orthoP');
  });

  it('letra declarada num proc ou numa seta não é do pacote', () => {
    expect(translate('proc(T) T(2) end')).toBe('proc(T) T(2) end');
    expect(translate('proc(n) local P; P(n) end')).toBe('proc(n) local P; P(n) end');
    expect(translate('(a, T) -> T(a)')).toBe('(a, T) -> T(a)');
    expect([...declaredNames(tokenize('proc(a::integer) local b, c; global d; a end; e -> e'))]).toEqual(
      expect.arrayContaining(['a', 'b', 'c', 'd', 'e']),
    );
  });

  it('acha o que a instrução redefine', () => {
    expect(assignedNames('T := 5')).toEqual([{ name: 'T', call: false }]);
    expect(assignedNames('a, T := 1, 2')).toEqual([{ name: 'T', call: false }, { name: 'a', call: false }]);
    expect(assignedNames('T(x, y) := x')).toEqual([{ name: 'T', call: true }]);
    expect(assignedNames('for k to 3 do U := k od')).toEqual([{ name: 'U', call: false }]);
    // dentro de um proc, o local é outro nome
    expect(assignedNames('f := proc() local P; P := 1 end')).toEqual([{ name: 'f', call: false }]);
    expect(assignedNames('W[1] := T(2, x)')).toEqual([]);
  });
});
