import { describe, expect, it } from 'vitest';
import { assignedNames, calledFunctions, errorFunction, headCall, implicitMultiplicationNames, loadedPackages } from '../../src/compat/calls';

describe('análise de instruções', () => {
  it('lista as funções chamadas, ignorando strings, crases e palavras-chave', () => {
    const calls = calledFunctions('if f(x) > 0 then print("g(y)") else `h(z)`(1) fi');
    expect(calls.map((c) => c.name)).toEqual(['f', 'print']);
  });

  it('reconhece pacote[função](...)', () => {
    expect(calledFunctions('linalg[det](A)')).toEqual([{ name: 'linalg[det]', func: 'det', pkg: 'linalg' }]);
  });

  it('comando principal: a chamada mais externa depois de :=', () => {
    expect(headCall('x := solve(eq, x)')?.name).toBe('solve');
    expect(headCall('plot(f(x), x=0..1)')?.name).toBe('plot');
    expect(headCall('A[1] := linalg[det](M)')?.name).toBe('linalg[det]');
    expect(headCall('a + f(x)')).toBeNull();
    expect(headCall('for i to 3 do od')).toBeNull();
  });

  it('nomes atribuídos e pacotes carregados', () => {
    expect(assignedNames('f := x -> x^2; g[1] := 2')).toEqual(['f', 'g']);
    expect(loadedPackages('with(plots): with( linalg, det )')).toEqual(['plots', 'linalg']);
  });

  it('função citada na mensagem de erro', () => {
    expect(errorFunction('Error, (in diff) bad Argument Value')).toBe('diff');
    expect(errorFunction('Syntax error, `;` unexpected')).toBeNull();
  });

  it('nomes tratados como multiplicação implícita pelo Giac', () => {
    expect(implicitMultiplicationNames(['Warning : using implicit multiplication for (trapezoid)(x^2,x=(0 .. 1),4)', 'Warning, outro'])).toEqual(['trapezoid']);
  });
});
