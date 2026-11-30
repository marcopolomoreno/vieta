import { beforeAll, describe, expect, it } from 'vitest';
import { indexedWrite, rewriteIndexed } from '../../src/compat/indexed';
import { Engine, type Output } from '../../src/kernel/engine';
import { loadGiacNode } from '../helpers/giac-node';

describe('atribuição a uma chamada', () => {
  it('com número, constante ou expressão entre os argumentos, guarda uma entrada', () => {
    expect(rewriteIndexed('f(0) := 1')).toBe('calc_remember("f",[0],1)');
    expect(rewriteIndexed('g(x, -1) := a+1: g(0, 0)')).toBe('calc_remember("g",[x,-1],a+1): g(0, 0)');
    expect(rewriteIndexed('p(Pi) := 3')).toBe('calc_remember("p",[Pi],3)');
    expect(rewriteIndexed("conj(rho['a']) := y")).toBe(`calc_remember("calc_conjugate",[calc_ix(rho,"rho",['a'])],y)`);
    expect(rewriteIndexed('conj(z) := zc')).toBe('calc_remember("calc_conjugate",[z],zc)');
    expect(rewriteIndexed('if c then f(1) := 2 fi')).toBe('if c then calc_remember("f",[1],2) fi');
  });

  it('só com nomes, continua definindo a função', () => {
    for (const code of ['f(x) := x^2', 'h(x, y) := x+y', 'f(n::integer) := n', 'f() := 1', 'f := x -> x', 'y := f(0)', 'if(x) = 1'])
      expect(rewriteIndexed(code)).toBe(code);
    expect(rewriteIndexed('p := proc() f(0) := 1 end proc')).toBe('p := proc() f(0) := 1 end proc');
  });

  it('é reconhecida como atribuição, para o engine mostrar o que foi guardado', () => {
    expect(indexedWrite(rewriteIndexed('f(0) := 1'))).toEqual({ name: 'f', target: 'f', byKey: true, call: true });
    expect(indexedWrite(rewriteIndexed('f(0) + 1'))).toBeNull();
  });
});

describe('tabelas de lembrança no Giac real', () => {
  let engine: Engine;
  beforeAll(async () => {
    engine = new Engine(await loadGiacNode());
  });
  const texts = (src: string) => engine.evaluate(src).map((o: Output) => ('text' in o ? o.text : ''));
  const fresh = (src: string) => texts(`restart; ${src}`);

  it('uma entrada vale só para aqueles argumentos', () => {
    expect(fresh('f(0) := 1; f(0), f(x), f(2); f(0) := 7; f(0); f(1.5) := a+1; f(1.5), f(1), f(0);')).toEqual([
      'f(0) := 1',
      '1,f(x),f(2)',
      'f(0) := 7',
      '7',
      'f(1.5) := a+1',
      'a+1,f(1),7',
    ]);
    expect(fresh('p(-1, Pi) := 3: p(-1, Pi), p(1, Pi); s(1) := 2, 3; s(1), 5; u(1) := {}: u(1), u(2);')).toEqual([
      '3,p(1,Pi)',
      's(1) := 2,3',
      '2,3,5',
      '{ },u(2)',
    ]);
  });

  it('o resto da função continua como era', () => {
    expect(fresh('g := x -> x^2: g(0) := 5: g(0), g(3), g(t);')).toEqual(['5,9,t^2']);
    expect(fresh('fib := n -> fib(n-1) + fib(n-2): fib(0) := 0: fib(1) := 1: fib(10);')).toEqual(['55']);
    expect(fresh('G := proc(n) n*G(n-1) end proc: G(0) := 1: G(5);')).toEqual(['120']);
  });

  it('redefinir a função, desatribuir ou reiniciar joga as entradas fora', () => {
    expect(fresh('g := x -> x^2: g(0) := 5: g := x -> x^3: g(0), g(3);')).toEqual(['0,27']);
    expect(texts('g(2) := 1: g(2), g(3);')).toEqual(['1,27']);
    expect(fresh("q(0) := 2: unassign('q'): q(0);")).toEqual(['q(0)']);
    expect(fresh('q(0) := 2: restart: q(0);')).toEqual(['q(0)']);
  });

  it('um nome que vale outra coisa não pode receber entradas', () => {
    expect(fresh('v := 3: v(0) := 1;')).toEqual(['Error, invalid left hand side of assignment']);
  });

  it('dentro de um laço aparece como atribuição', () => {
    expect(fresh('for k to 2 do f(0) := k; f(0) od;')).toEqual(['f(0) := 1', '1', 'f(0) := 2', '2']);
  });

  it('conjugate de um símbolo declarado, e o de resto como antes', () => {
    expect(fresh('conjugate(z) := zc; conjugate(z), conjugate(2+I), conjugate(a*b); z*conjugate(z) + conjugate(w);')).toEqual([
      'conjugate(z) := zc',
      'zc,2-I,a*b',
      'z*zc+w',
    ]);
    expect(texts('conjugate(w) := wc: conjugate(w) + conjugate(z), conjugate([z, 2*I]);')).toEqual(['wc+zc,[z,-2*I]']);
    expect(texts('restart; conjugate(z);')).toEqual(['z']);
  });

  it('o caso da worksheet de Bloch', () => {
    expect(
      fresh("rho['a'] := x['a'] + I*y['a']: conjugate(rho['a']) := x['a'] - I*y['a']: expand(rho['a']*conjugate(rho['a']));"),
    ).toEqual(['x[a]^2+y[a]^2']);
  });
});
