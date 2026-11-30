import { beforeAll, describe, expect, it } from 'vitest';
import { echoBody } from '../../src/compat/echo';
import { Engine } from '../../src/kernel/engine';
import { loadGiacNode } from '../helpers/giac-node';

describe('echoBody', () => {
  const calls = (code: string) => echoBody(code)?.split('calc_echo(').length! - 1;

  it('só laços e if', () => {
    for (const code of ['x := 1', 'diff(x^2, x)', 'f := proc(x) if x > 0 then x fi end', '`if`(a, b, c)', 'forget(f)'])
      expect(echoBody(code)).toBeNull();
    for (const code of ['for k to 3 do k od', 'while x < 3 do x := x+1 end do', 'if a then b elif c then d else e end if', 'do break od'])
      expect(echoBody(code)).not.toBeNull();
  });

  it('um nível só: o que está num bloco interno não ganha chamada', () => {
    expect(calls('for i to 2 do for j to 2 do j od od')).toBe(0);
    expect(calls('for i to 2 do if i > 0 then i fi; i od')).toBe(1);
    expect(calls('if a then for j to 2 do j od; b; c else d fi')).toBe(3);
    expect(calls('for i to 2 do f := proc(x) local y; y := x; y end proc od')).toBe(1);
    expect(calls('for x in map(proc(t) t; t end, L) do x od')).toBe(1);
  });

  it('o que não tem valor fica como está', () => {
    expect(calls('for i to 2 do break; next; error "x"; f(x) := 1 od')).toBe(0);
    expect(calls('for i to 2 do od')).toBe(0);
  });

  it('laço mal formado vai ao Giac sem mudança', () => {
    expect(echoBody('for i to 2 do i')).toBeNull();
  });
});

describe('resultados dentro de laços e if (como no Maple, printlevel 1)', () => {
  let engine: Engine;
  beforeAll(async () => {
    engine = new Engine(await loadGiacNode());
  });
  const shown = (src: string) =>
    engine.evaluate(`restart; ${src}`).map((o) => (o.kind === 'plot' ? 'gráfico' : 'text' in o ? o.text : o.kind));

  it('cada volta mostra o resultado, e nada ao final', () => {
    expect(shown('for k to 3 do k^2 od;')).toEqual(['1', '4', '9']);
    expect(shown('for k to 0 do k od;')).toEqual([]);
    expect(shown('while false do 1 od;')).toEqual([]);
    expect(shown('for z in [a, b] do z^2 od;')).toEqual(['a^2', 'b^2']);
    expect(shown('for k from 2 by -1 to 1 do k end do;')).toEqual(['2', '1']);
  });

  it('o terminador do laço decide; o de dentro não importa', () => {
    expect(shown('for k to 2 do k: od;')).toEqual(['1', '2']);
    expect(shown('for k to 2 do k; od:')).toEqual([]);
  });

  it('atribuições com o nome à esquerda', () => {
    expect(shown('s := 0: for k to 2 do s := s+k; s end do;')).toEqual(['s := 1', '1', 's := 3', '3']);
    expect(shown('for k to 2 do a[k] := k^2 od;')).toEqual(['a[1] := 1', 'a[2] := 4']);
    expect(shown('M := [[0,0],[0,0]]: for k to 2 do M[k][1] := k od;')).toEqual(['M[k][1] := 1', 'M[k][1] := 2']);
    expect(shown('for k to 1 do u, v := k, k+1; Gamma := k; epsilon := Pi od;')).toEqual(['u, v := 1,2', 'Gamma := 1', 'epsilon := Pi']);
    expect(shown("for k to 1 do y := 'y' od;")).toEqual(['y := y']);
    expect(shown('for k to 1 do g := proc(t) t end proc od;')).toEqual(['g := proc(t) t end proc']);
  });

  it('sequências, listas, equações e gráficos', () => {
    expect(shown('for k to 2 do seq(i, i=1..k) od;')).toEqual(['1', '1,2']);
    expect(shown('for k to 1 do [k, k+1], {k}; x^2-k = 0; a+a od;')).toEqual(['[1,2],{1}', 'x^2-1=0', '2*a']);
    expect(shown('for k to 2 do plot(x^k, x=0..1) od;')).toEqual(['gráfico', 'gráfico']);
    expect(shown('for k to 2 do NULL; print(k) od;')).toEqual(['1', '2']);
  });

  it('if: o ramo escolhido; dentro de um laço é o segundo nível e não mostra', () => {
    expect(shown('if 1 > 0 then 5 fi;')).toEqual(['5']);
    expect(shown('if 1 < 0 then 5 fi;')).toEqual([]);
    expect(shown('if 1<0 then 1 else a := 3: a+a end if;')).toEqual(['a := 3', '6']);
    expect(shown('for k to 3 do if k > 1 then k fi od;')).toEqual([]);
    expect(shown('for k to 5 do if k = 3 then break fi; k od;')).toEqual(['1', '2']);
  });

  it('% é o último resultado, dentro e depois do laço', () => {
    expect(shown('7; for k to 2 do k*10; % + 1 od; %%;')).toEqual(['7', '10', '11', '20', '21', '20']);
  });

  it('um erro para o laço e não vira resultado', () => {
    const f = 'f := proc(x) if x > 1 then error "ruim %1", x fi; x end proc:';
    expect(shown(`${f} for k to 3 do f(k); printf("depois\\n") od;`)).toEqual(['1', 'depois', 'Error, ruim 2']);
    expect(shown('for k to 3 do op(5, [1]) od;')).toEqual(['Error, (in op) invalid dimension']);
  });

  it('erro de sintaxe é o do código escrito', () => {
    expect(shown('for k to 2 do k + od;')).toEqual(['Syntax error, `od` unexpected']);
    expect(shown('for k to 2 do foo(k, ) od;')).toEqual(['Syntax error, `)` unexpected']);
  });

  it('saem durante o cálculo, uma a uma', () => {
    const steps: number[] = [];
    engine.evaluate('restart; for k to 3 do k od;', undefined, undefined, (added) => steps.push(added.length));
    expect(steps).toEqual([1, 1, 1]);
  });
});
