import { beforeAll, describe, expect, it } from 'vitest';
import { Engine, type Output } from '../../src/kernel/engine';
import { loadGiacNode } from '../helpers/giac-node';

let engine: Engine;
beforeAll(async () => {
  engine = new Engine(await loadGiacNode());
});

const run = (src: string): Output[] => engine.evaluate(src);
const one = (src: string) => {
  const out = run(src);
  expect(out).toHaveLength(1);
  return out[0];
};

describe('Engine (Giac real em Node)', () => {
  it('avalia os comandos do spike', () => {
    expect(one('diff(sin(x)^2,x);')).toMatchObject({ kind: 'math', text: '2*cos(x)*sin(x)' });
    expect(one('int(1/(1+x^2),x);')).toMatchObject({ kind: 'math', latex: '\\mathrm{arctan}\\left(x\\right)' });
    expect(one('solve(x^2-2=0,x);')).toMatchObject({ kind: 'math', text: '-sqrt(2),sqrt(2)' });
  });

  it('não mostra o valor aproximado que o caseval acrescenta', () => {
    expect(one('3/4;')).toMatchObject({ kind: 'math', text: '3/4', latex: '\\frac{3}{4}' });
  });

  it('usa Digits=10 e floats no estilo .3333333333', () => {
    expect(one('evalf(1/3);')).toMatchObject({ latex: '.3333333333' });
  });

  it('mostra atribuições como nome := valor', () => {
    expect(one('a:=3;')).toMatchObject({ kind: 'math', text: 'a := 3', latex: 'a\\mathrel{:=}3' });
  });

  it('`:` suprime a saída e `;` em várias instruções mostra cada uma', () => {
    expect(run('b:=2:')).toEqual([]);
    expect(run('c:=1; d:=c+1;').map((o) => (o as { text: string }).text)).toEqual(['c := 1', 'd := 2']);
  });

  it('procedimentos aparecem em texto', () => {
    expect(one('f:=proc(x) local y; y:=x^2; y+1 end;')).toEqual({
      kind: 'code',
      text: 'f := proc(x) local y; y:=x^2; y+1 end proc',
    });
    expect(one('f(3);')).toMatchObject({ text: '10' });
  });

  it('erro de sintaxe no formato do Maple', () => {
    expect(one('x+;')).toEqual({ kind: 'error', text: 'Syntax error, `;` unexpected' });
    expect(one('(x+1));')).toEqual({ kind: 'error', text: 'Syntax error, `)` unexpected' });
  });

  it('error do usuário com %1', () => {
    expect(one('error "valor ruim: %1", 7;')).toEqual({ kind: 'error', text: 'Error, valor ruim: 7' });
  });

  it('erro dentro de função conhecida', () => {
    expect(one('diff();')).toEqual({ kind: 'error', text: 'Error, (in diff) bad Argument Value' });
  });

  it('um erro interrompe o resto do grupo', () => {
    const out = run('e1:=1; x+; e2:=2;');
    expect(out.map((o) => o.kind)).toEqual(['math', 'error']);
  });

  it('instrução sem terminador: premature end of input', () => {
    expect(run('p1:=5; p1+1')).toEqual([
      { kind: 'math', latex: '\\mathit{p1}\\mathrel{:=}5', text: 'p1 := 5' },
      { kind: 'warning', text: 'Warning, premature end of input' },
    ]);
  });

  it('restart limpa as variáveis', () => {
    run('zz:=9:');
    expect(one('restart; zz;')).toMatchObject({ text: 'zz' });
  });

  it('print gera saída mesmo com :', () => {
    expect(run('print(x^2):')).toEqual([{ kind: 'print', latex: '{x}^{2}', text: 'x^2' }]);
  });

  it('NULL não gera saída', () => {
    expect(run('NULL;')).toEqual([]);
  });
});
