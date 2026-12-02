import { beforeAll, describe, expect, it } from 'vitest';
import { preprocess } from '../../src/compat/preprocess';
import { describeAssumption } from '../../src/compat/shims/assume';
import { Engine, type Output } from '../../src/kernel/engine';
import { loadGiacNode } from '../helpers/giac-node';

describe('assume', () => {
  it('uma chamada do Giac por hipótese; a segunda sobre o mesmo nome soma-se à primeira', () => {
    expect(preprocess('assume(b>0, b<1)')).toBe(
      'calc_quiet([ifte(type(b)==DOM_IDENT,assume(b>0),0),ifte(type(b)==DOM_IDENT,additionally(b<1),0)])',
    );
    expect(preprocess('assume(n, posint)')).toBe(
      'calc_quiet([ifte(type(n)==DOM_IDENT,assume(n,integer),0),ifte(type(n)==DOM_IDENT,additionally(n>0),0)])',
    );
    expect(preprocess('additionally(x::RealRange(Open(0), infinity))')).toBe(
      'calc_quiet([ifte(type(x)==DOM_IDENT,additionally(x>0),0)])',
    );
  });

  it('o til de a~ (nome com hipóteses) sai antes de ir ao Giac', () => {
    expect(preprocess('sqrt(a~^2) + b~')).toBe(preprocess('sqrt(a^2) + b'));
    expect(preprocess('x~y')).toBe('x~y');
  });

  it('um tipo que não conhecemos vai ao Giac como está', () => {
    expect(preprocess('assume(n, prime)')).toBe('assume(n, prime)');
  });

  it('descreve a resposta do about como o Maple', () => {
    const cases: [string, string | null][] = [
      ['assume[[],[line[0,+infinity]],[0]]', 'RealRange(Open(0),infinity)'],
      ['assume[[],[line[-infinity,2]],[]]', 'RealRange(-infinity,2)'],
      ['assume[integer]', 'integer'],
      ['assume[double]', 'real'],
      ['assume[integer,[line[0,5]],[0,5]]', 'AndProp(integer,RealRange(Open(0),Open(5)))'],
      ['assume[[],[[-infinity,+infinity]],[0]]', 'AndProp(real,Non(0))'],
      ['assume[[],[line[0,+infinity]],[0,2]]', 'AndProp(RealRange(Open(0),infinity),Non(2))'],
      [
        'assume[[],[line[-infinity,-1],line[1,+infinity]],[-1,1]]',
        'OrProp(RealRange(-infinity,Open(-1)),RealRange(Open(1),infinity))',
      ],
      ['x', null],
    ];
    for (const [raw, said] of cases) expect(describeAssumption(raw)).toBe(said);
  });
});

describe('hipóteses no Giac real', () => {
  let engine: Engine;
  beforeAll(async () => {
    engine = new Engine(await loadGiacNode());
  });
  const texts = (src: string) => engine.evaluate(`restart; ${src}`).map((o: Output) => ('text' in o ? o.text : o.kind));

  it('assume não mostra nada e o about diz o que se sabe', () => {
    expect(texts('assume(a>0); additionally(a<1); about(a); about(z);')).toEqual([
      'a:\n  is assumed to be: RealRange(Open(0),Open(1))',
      'z:\n  nothing known about this object',
    ]);
    expect(texts('assume(Gamma>0): about(Gamma);')).toEqual(['Gamma:\n  is assumed to be: RealRange(Open(0),infinity)']);
  });

  it("unassign e x := 'x' desfazem a hipótese", () => {
    const nothing = 'a:\n  nothing known about this object';
    expect(texts("assume(a>0): unassign('a'): about(a);")).toEqual([nothing]);
    expect(texts("assume(a>0): a := 'a': about(a);")).toEqual([nothing]);
  });

  it('a hipótese decide integrais com parâmetro', () => {
    expect(texts('assume(k>0): int(exp(-k*t), t=0..infinity);')).toEqual(['1/k']);
  });
});
