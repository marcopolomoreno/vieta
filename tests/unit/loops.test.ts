import { beforeAll, describe, expect, it } from 'vitest';
import { rewriteLoops } from '../../src/compat/loops';
import { detokenize, tokenize } from '../../src/compat/tokens';
import { Engine } from '../../src/kernel/engine';
import { loadGiacNode } from '../helpers/giac-node';

const rewrite = (src: string) => detokenize(rewriteLoops(tokenize(src)));

describe('rewriteLoops', () => {
  it('laço com from, by ou to e sem for ganha um contador', () => {
    expect(rewrite('to 3 do x od')).toBe('for calc_loop1 to 3 do x od');
    expect(rewrite('from 2 to 4 do od; by 2 to 5 do end do')).toBe('for calc_loop1 from 2 to 4 do od; for calc_loop2 by 2 to 5 do end do');
    expect(rewrite('to 2 do to 3 do od od')).toBe('for calc_loop1 to 2 do for calc_loop2 to 3 do od od');
  });

  it('do sem cabeçalho é um laço sem fim', () => {
    expect(rewrite('do break od')).toBe('for calc_loop1 do break od');
    expect(rewrite('if a then do break end do end if')).toBe('if a then for calc_loop1 do break end do end if');
  });

  it('o que o Giac já entende fica como está', () => {
    for (const code of ['for k to 3 do od', 'while x < 3 do od', 'for k while k < 3 do od', 'for k from 1 by 2 to 5 do od', 'for z in L do od', 'x in {1}', 'f := proc(x) x end do_not'])
      expect(rewrite(code)).toBe(code);
  });

  it('to ou in com while: a condição passa para o começo do corpo', () => {
    expect(rewrite('for k to 9 while k < 4 do s od').replace(/\s+/g, ' ')).toBe('for k to 9 do if not (k < 4) then break fi; s od');
    expect(rewrite('for z in L while z < 3 do od').replace(/\s+/g, ' ')).toBe('for z in L do if not (z < 3) then break fi; od');
    expect(rewrite('to 9 while a do od').replace(/\s+/g, ' ')).toBe('for calc_loop1 to 9 do if not (a) then break fi; od');
  });

  it('num procedimento o contador é local dele', () => {
    expect(rewrite('proc() to 2 do od end')).toBe('proc() local calc_loop1; for calc_loop1 to 2 do od end');
    expect(rewrite('proc(a) local b; to a do od end')).toBe('proc(a) local calc_loop1, b; for calc_loop1 to a do od end');
    expect(rewrite('proc() option remember; do od end proc')).toBe('proc() local calc_loop1; option remember; for calc_loop1 do od end proc');
    expect(rewrite('proc() proc() to 1 do od end; to 2 do od end')).toBe(
      'proc() local calc_loop2; proc() local calc_loop1; for calc_loop1 to 1 do od end; for calc_loop2 to 2 do od end',
    );
  });

  it('um proc no cabeçalho tem os seus próprios laços', () => {
    expect(rewrite('for x in map(proc(t) to 1 do od end, L) do od')).toBe('for x in map(proc(t) local calc_loop1; for calc_loop1 to 1 do od end, L) do od');
  });
});

describe('laços e `if` em forma de função no Giac real', () => {
  let engine: Engine;
  beforeAll(async () => {
    engine = new Engine(await loadGiacNode());
  });
  const shown = (src: string) => engine.evaluate(`restart; ${src}`).map((o) => ('text' in o ? o.text.replace(/\s+/g, ' ').trim() : o.kind));

  it('to, from, by e do sozinho', () => {
    expect(shown('to 2 do 7 od;')).toEqual(['7', '7']);
    expect(shown('n := 0: from 2 to 4 do n := n+1 end do: by 2 to 6 do n := n+1 od: n;')).toEqual(['6']);
    expect(shown('n := 0: to 2 do to 3 do n := n+1 od od: n;')).toEqual(['6']);
    expect(shown('k := 0: do k := k+1: if k > 2 then break fi od: k;')).toEqual(['3']);
  });

  it('while junto com to ou in', () => {
    expect(shown('s := 0: for k to 10 while k < 4 do s := s+k od: s, k;')).toEqual(['6,4']);
    expect(shown('s := 0: for z in [1,2,3,4] while z < 3 do s := s+z od: s;')).toEqual(['3']);
    expect(shown('n := 0: to 10 while n < 3 do n := n+1 od: n;')).toEqual(['3']);
  });

  it('chamadas recursivas e aninhadas não mexem no contador umas das outras', () => {
    expect(shown('p := proc(m) local n; n := 0; to 2 do if m > 0 then n := n+p(m-1) fi; n := n+1 od; n end proc: p(2);')).toEqual(['14']);
    expect(shown('q := proc() local c; c := 0; to 2 do c := c+1 od; c end proc: p := proc() local t; t := 0; to 3 do t := t+q() od; t end proc: p();')).toEqual(['6']);
  });

  it('o procedimento exibido não mostra o contador', () => {
    expect(shown('p := proc(m) local n; n := 0; to m do n := n+1 od; do break od; n end proc: p;')).toEqual([
      'proc(m) local n; n:=0; to m do n:=n+1; od; do break; od; n end proc',
    ]);
  });

  it('um proc no cabeçalho de um laço mostrado', () => {
    expect(shown('for x in map(proc(t) local j; to 1 do j := t od; j end proc, [a, b]) do x od;')).toEqual(['a', 'b']);
  });

  it('`if`: só o ramo escolhido é avaliado; um ramo pode ser sequência ou NULL', () => {
    expect(shown('`if`(2 < 1, op(5,[1]), 7);')).toEqual(['7']);
    expect(shown('`if`(a = b, 1, 2), `if`(a <> b, 1, 2);')).toEqual(['2,1']);
    expect(shown('seq(`if`(isprime(k), k, NULL), k=1..20);')).toEqual(['2,3,5,7,11,13,17,19']);
    expect(shown('for k to 4 do `if`(irem(k,2) = 0, k, -k) od;')).toEqual(['-1', '2', '-3', '4']);
  });

  it('`if` num procedimento exibido volta como foi escrito', () => {
    expect(shown('f := x -> `if`(x < 0, -x, 0): f;')).toEqual(['(x)->`if`(x<0,-x,0)']);
    expect(shown('g := proc(x) `if`(x < 0, `if`(x < -1, 2, NULL), [x, {}]) end proc: g;')).toEqual([
      'proc(x) `if`(x<0,`if`(x<-1,2,NULL),[x,{ }]) end proc',
    ]);
  });

  it('condição que não dá para decidir', () => {
    const message = 'Error, cannot determine if this expression is true or false';
    expect(shown('`if`(y > 0, 1, 0);')).toEqual([message]);
    expect(shown('if y > 0 then 1 fi;')).toEqual([message]);
  });

  it('comparação com = numa função não gera aviso', () => {
    expect(shown('h := n -> `if`(n = 0, 1, 2): h(0), h(1);')).toEqual(['1,2']);
  });
});
