import { beforeAll, describe, expect, it } from 'vitest';
import { rewriteIndexed } from '../../src/compat/indexed';
import { Engine, type Output } from '../../src/kernel/engine';
import { loadGiacNode } from '../helpers/giac-node';

describe('rewriteIndexed', () => {
  it('leitura vira calc_ix e escrita calc_set', () => {
    expect(rewriteIndexed('W[ab] + 1')).toBe('calc_ix(W,"W",[ab]) + 1');
    expect(rewriteIndexed('W[dc] := -1')).toBe('W[dc] := calc_set(W,"W",[dc],-1)');
    expect(rewriteIndexed('A[i,j] := B[i]: x')).toBe('A[i,j] := calc_set(A,"A",[i,j],calc_ix(B,"B",[i])): x');
  });

  it('o valor termina no fechamento do if/for', () => {
    expect(rewriteIndexed('for i to 3 do A[i] := 0 od')).toBe('for i to 3 do A[i] := calc_set(A,"A",[i],0) od');
    expect(rewriteIndexed('if c then A[1] := f(x, y) else 0 fi')).toBe('if c then A[1] := calc_set(A,"A",[1],f(x, y)) else 0 fi');
  });

  it('deixa nativos: chamadas indexadas, aspas, procs e A[]', () => {
    expect(rewriteIndexed('D[1](f)')).toBe('D[1](f)');
    expect(rewriteIndexed("unassign('W[dc]')")).toBe("unassign('W[dc]')");
    expect(rewriteIndexed('f := proc(t) t[1] end proc')).toBe('f := proc(t) t[1] end proc');
    expect(rewriteIndexed('A[2][1]')).toBe('A[2][1]');
  });
});

describe('nomes indexados no Giac real', () => {
  let engine: Engine;
  beforeAll(async () => {
    engine = new Engine(await loadGiacNode());
  });
  const texts = (src: string) => engine.evaluate(src).map((o: Output) => ('text' in o ? o.text : ''));

  it('entrada não atribuída de uma tabela continua simbólica', () => {
    engine.evaluate('restart;');
    expect(texts('W[dc] := -1: W[ab]; q := W[ab] + W[dc]; solve(q = 0, W[ab]);')).toEqual(['W[ab]', 'q := W[ab]-1', '1']);
  });

  it('atribuição depois vale nas expressões guardadas antes', () => {
    engine.evaluate('restart;');
    expect(texts('q := rho[1] + 2: rho[1] := 5: q;')).toEqual(['7']);
  });

  it('guardar 0 não apaga a entrada', () => {
    engine.evaluate('restart;');
    expect(texts('A[1] := 0: A[2] := 3: A[1] + A[2] + A[3];')).toEqual(['A[3]+3']);
  });

  it('solve com incógnitas indexadas numa tabela já usada (dois-niveis-fwm)', () => {
    engine.evaluate('restart;');
    const out = texts('W[dc] := -1: sol := solve({W[ab] + W[ba] = 2, W[ab] - W[ba] = W[dc]}, {W[ab], W[ba]});');
    expect(out).toEqual(['sol := {W[ab]=(1/2),W[ba]=(3/2)}']);
  });

  it('listas e matrizes seguem nativas; unassign apaga a entrada', () => {
    engine.evaluate('restart;');
    expect(texts("L := [5,6]: M := Matrix([[1,2],[3,4]]): L[2] + M[2,1]; W[dc] := 3: unassign('W[dc]'): W[dc];")).toEqual(['9', 'W[dc]']);
  });
});
