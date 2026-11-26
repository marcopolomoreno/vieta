import { describe, expect, it } from 'vitest';
import { splitStatements } from '../../src/compat/split';

const codes = (s: string) => splitStatements(s).map((x) => [x.code, x.terminator]);

describe('splitStatements', () => {
  it('separa por ; e :', () => {
    expect(codes('a:=1; b:=2: c;')).toEqual([
      ['a:=1', ';'],
      ['b:=2', ':'],
      ['c', ';'],
    ]);
  });

  it('não corta em := nem em ::', () => {
    expect(codes('f:=proc(x::integer) x end;')).toEqual([['f:=proc(x::integer) x end', ';']]);
  });

  it('mantém o corpo de proc inteiro', () => {
    expect(codes('f:=proc(x) local y; y:=x^2; y+1 end; f(2);')).toEqual([
      ['f:=proc(x) local y; y:=x^2; y+1 end', ';'],
      ['f(2)', ';'],
    ]);
  });

  it('aceita end proc / end if / end do', () => {
    const src = 'g:=proc(n) if n<2 then 1 else n*g(n-1) end if end proc: g(5);';
    expect(codes(src)).toEqual([
      ['g:=proc(n) if n<2 then 1 else n*g(n-1) end if end proc', ':'],
      ['g(5)', ';'],
    ]);
  });

  it('aceita if/fi e for/od aninhados', () => {
    const src = 'for i to 3 do if i>1 then s:=s+i; fi; od; s;';
    expect(codes(src)).toEqual([
      ['for i to 3 do if i>1 then s:=s+i; fi; od', ';'],
      ['s', ';'],
    ]);
  });

  it('ignora ; dentro de strings, crases e parênteses', () => {
    expect(codes('print("a;b"); `x;y`:=1; f(a;b);')).toEqual([
      ['print("a;b")', ';'],
      ['`x;y`:=1', ';'],
      ['f(a;b)', ';'],
    ]);
  });

  it('remove comentários', () => {
    expect(codes('x:=1; # comentário; com ;\ny;')).toEqual([
      ['x:=1', ';'],
      ['y', ';'],
    ]);
  });

  it('marca instrução sem terminador', () => {
    expect(codes('a; b')).toEqual([
      ['a', ';'],
      ['b', null],
    ]);
  });

  it('não confunde identificadores que contêm palavras-chave', () => {
    expect(codes('endx:=1; done:=2; fifo;')).toEqual([
      ['endx:=1', ';'],
      ['done:=2', ';'],
      ['fifo', ';'],
    ]);
  });

  it('strings com aspas escapadas', () => {
    expect(codes('s:="a\\"b;c"; t:="x""y;z";')).toEqual([
      ['s:="a\\"b;c"', ';'],
      ['t:="x""y;z"', ';'],
    ]);
  });

  it('entrada vazia ou só comentário', () => {
    expect(codes('')).toEqual([]);
    expect(codes('  # nada\n')).toEqual([]);
  });
});
