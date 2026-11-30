import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Engine, type Output } from '../../src/kernel/engine';
import { loadGiacNode } from '../helpers/giac-node';

let engine: Engine;
beforeAll(async () => {
  engine = new Engine(await loadGiacNode());
});
beforeEach(() => {
  engine.evaluate('restart:');
});

const texts = (src: string) => engine.evaluate(src).map((o: Output) => ('text' in o ? o.text : o.kind));

describe('assuming', () => {
  it.each([
    ['sqrt(a^2) assuming a>0;', 'a'],
    ['sqrt(a^2) assuming a::negative;', '-a'],
    ['sqrt(a^2) + sqrt(b^2) assuming a>0, b>0;', 'a+b'],
    ['sqrt(a^2) + sqrt(b^2) assuming a>0 and b<0;', 'a-b'],
    ['sqrt(a^2) + sqrt(b^2) assuming positive;', 'a+b'],
    ['sin(n*Pi) assuming n::integer;', '0'],
    ['sin(n*Pi), sqrt(n^2) assuming n::posint;', '0,n'],
    ['int(exp(-w*x), x=0..infinity) assuming w>0;', '1/w'],
    ['y := sqrt(a^2) assuming a>0;', 'y := a'],
    ['sqrt(Gamma^2) assuming Gamma>0;', 'Gamma'],
    ['k := 3: sqrt(k^2) assuming k<0; k;', '3'],
  ])('%s', (input, expected) => {
    expect(texts(input).at(-1)).toBe(expected);
  });

  it('vale só durante a instrução', () => {
    expect(texts('sqrt(a^2) assuming a>0; sqrt(a^2); about(a);')).toEqual(['a', 'abs(a)', 'a:\n  nothing known about this object']);
  });

  it('soma-se às hipóteses de antes, que continuam depois', () => {
    expect(texts('assume(n, integer): sin(n*Pi), sqrt(n^2) assuming n>0; sin(n*Pi), sqrt(n^2);')).toEqual(['0,n', '0,abs(n)']);
  });

  it('um tipo junta-se a uma hipótese de antes', () => {
    expect(texts('assume(n>0): sin(n*Pi) assuming n::integer; sin(n*Pi), sqrt(n^2);')).toEqual(['0', 'sin(n*Pi),n']);
  });

  it('um erro na expressão não deixa a hipótese para trás', () => {
    const out = engine.evaluate('f := proc(v) error "falhou" end: f(a) assuming a>0;');
    expect(out.at(-1)?.kind).toBe('error');
    expect(texts('sqrt(a^2);')).toEqual(['abs(a)']);
  });

  it('hipótese desconhecida dá erro', () => {
    expect(texts('sqrt(a^2) assuming a::qualquer;')).toEqual(['Error, (in assuming) unsupported property']);
  });

  it('dentro de um laço ou procedimento dá erro em vez de um resultado errado', () => {
    expect(texts('for k to 2 do sqrt(a^2) assuming a>0 od;')).toEqual(['Error, (in assuming) only supported at the top level of a statement']);
  });

  it('num texto a palavra não conta', () => {
    expect(texts('"assuming";')).toEqual(['"assuming"']);
  });
});
