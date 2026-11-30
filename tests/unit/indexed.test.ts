import { beforeAll, describe, expect, it } from 'vitest';
import { indexedWrite, rewriteIndexed } from '../../src/compat/indexed';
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

  it('lista depois de palavra reservada não é índice', () => {
    expect(rewriteIndexed('for z in [a, b] do [z] od')).toBe('for z in [a, b] do [z] od');
    expect(rewriteIndexed('if x in {1} then [x] else [y] fi')).toBe('if x in {1} then [x] else [y] fi');
  });

  it('em A[i][j] := v, que segue nativo, só o valor ganha o calc_keep', () => {
    expect(rewriteIndexed('A[2][1] := B[1]')).toBe('A[2][1] := calc_keep(calc_ix(B,"B",[1]))');
    expect(rewriteIndexed('for i to 3 do A[i][1] := 0 od')).toBe('for i to 3 do A[i][1] := 0 od');
  });

  it('reconhece a atribuição indexada do nível de cima', () => {
    const write = (src: string) => indexedWrite(rewriteIndexed(src));
    expect(write('a[b[1]] := 2')).toEqual({ name: 'a', target: 'a[calc_ix(b,"b",[1])]', byKey: true });
    expect(write('A[2][1] := 5')).toEqual({ name: 'A', target: 'A[2][1]', byKey: false });
    for (const s of ['x := 1', 'a[1] + 2', 'for i to 3 do a[i] := 0 od', 'f := proc() a[1] := 2 end']) expect(write(s)).toBeNull();
  });
});

describe('nomes indexados no Giac real', () => {
  let engine: Engine;
  beforeAll(async () => {
    engine = new Engine(await loadGiacNode());
  });
  const texts = (src: string) => engine.evaluate(src).map((o: Output) => ('text' in o ? o.text : ''));

  it('for sobre uma lista escrita na hora', () => {
    engine.evaluate('restart;');
    expect(texts('s := 0: for z in [1, 2, 3] do s := s+z od: s;')).toEqual(['6']);
  });

  it('uma atribuição indexada mostra o que foi atribuído, não a tabela', () => {
    engine.evaluate('restart;');
    expect(texts('a[1] := 7; a[2] := x+x; i := 3: a[i] := a[1]+a[2]; a[1] := 0;')).toEqual([
      'a[1] := 7',
      'a[2] := 2*x',
      'a[3] := 2*x+7',
      'a[1] := 0',
    ]);
    expect(texts("rho['11,dc'] := 1; T[m,n] := y; Gamma[12] := 5/2;")).toEqual(['rho[11,dc] := 1', 'T[m,n] := y', 'Gamma[12] := 5/2']);
    expect(texts('s[1] := solve(z^2=4, z);')).toEqual(['s[1] := -2,2']);
    expect(texts('e[1] := 1, 2; e[1]; e[1][2] := 3, 4;')).toEqual(['e[1] := 1,2', '1,2', 'e[1][2] := 3,4']);
  });

  it('em listas e matrizes também, inclusive com dois pares de colchetes', () => {
    engine.evaluate('restart;');
    expect(texts('L := [1,2,3]: L[2] := 9; M := matrix(2,2,0): M[1,2] := 5; N := [[1,2],[3,4]]: N[1][2] := 9; N;')).toEqual([
      'L[2] := 9',
      'M[1,2] := 5',
      'N[1][2] := 9',
      '[[1,9],[3,4]]',
    ]);
    expect(texts('b[1][2] := 3;')).toEqual(['b[1][2] := 3']);
  });

  it('o % depois de uma atribuição indexada é o valor atribuído', () => {
    engine.evaluate('restart;');
    expect(texts('a[1] := 7: %; a[2] := 8; % + 1;')).toEqual(['7', 'a[2] := 8', '9']);
  });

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
