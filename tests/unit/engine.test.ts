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

  // O ilaplace do Giac guardava uma hipótese sob um nome local, apagado em seguida: a tabela de
  // variáveis ficava apontando para memória liberada (patch em scripts/giac-wasm/build-giac.sh)
  it('ilaplace e dsolve de sistema não deixam nome solto na tabela de variáveis', async () => {
    const giac = await loadGiacNode();
    run('restart;');
    run('dsolve({diff(x(t),t)=y(t), diff(y(t),t)=-x(t)}, {x(t), y(t)});');
    giac.caseval('ilaplace(1/(s+1),s,t)');
    // nome vazio ou com bytes soltos
    const broken = () => giac.caseval('VARS()').slice(1, -1).split(',').filter((n) => !/^[ -~]+$/.test(n));
    expect(broken()).toEqual([]);
    // com exponencial no denominador (soma periódica), repetido e depois de um restart
    for (const restart of [false, false, true]) {
      if (restart) run('restart;');
      giac.caseval('ilaplace(1/(s*(1-exp(-2*s))),s,t)');
      expect(broken()).toEqual([]);
    }
    // no modo xcas a soma periódica chega ao fim, e é aí que a hipótese é feita
    giac.caseval('maple_mode(0)');
    for (let i = 0; i < 2; i++) expect(giac.caseval('ilaplace(1/(s*(1-exp(-2*s))),s,t)')).toContain('Heaviside(t-2)');
    expect(broken()).toEqual([]);
    run('restart;');
    expect(run('assign(u(t)=2*t); u(3);').at(-1)).toMatchObject({ text: '6' });
  });

  it('erro interno do Giac (exceção C++) não derruba o kernel (Giac 2.1, exceções exnref)', () => {
    // no giacjs 1.9 este linsolve abortava o módulo inteiro
    const out = one('linsolve([seq(add((i+j)^2*x[j],j=1..8)=i,i=1..8)],[seq(x[j],j=1..8)]);');
    expect(out).toMatchObject({ kind: 'math' });
    expect(one('int(exp(-x^2)*sin(x)^x, x=0..infinity);').kind).not.toBe('error');
    expect(one('1+1;')).toMatchObject({ text: '2' });
  });

  it('o caseval do build próprio avalia por completo (patch em build-giac.sh)', async () => {
    const g = await loadGiacNode();
    g.caseval('calc_tlv1 := calc_tlv2');
    g.caseval('calc_tlv2 := 4');
    expect(g.caseval('calc_tlv1')).toBe('4'); // o giacjs 1.9 dava calc_tlv2
    g.caseval('purge(calc_tlv1, calc_tlv2)');
    g.takeLog();
  });

  it('avaliação completa no nível de cima, como o Maple', () => {
    expect(one('a1 := b1+1;')).toMatchObject({ text: 'a1 := b1+1' });
    run('b1 := 5:');
    expect(one('a1;')).toMatchObject({ text: '6' });
    run('c1 := a1+1: b1 := 7:');
    expect(one('c1;')).toMatchObject({ text: '7' }); // o lado direito foi avaliado na atribuição
    expect(one('a1;')).toMatchObject({ text: '8' });
  });

  it('recursão funda dá erro em vez de lixo ou de travar (patch em build-giac.sh)', () => {
    run('rf := proc(n) if n=0 then 0 else rf(n-1)+1 fi end:');
    expect(one('rf(50);')).toMatchObject({ text: '50' });
    expect(one('rf(500);')).toEqual({ kind: 'error', text: 'Error, too many levels of recursion' });
    run('rg := proc(n) rg(n+1) end:');
    expect(one('rg(1);')).toEqual({ kind: 'error', text: 'Error, too many levels of recursion' });
    expect(one('1+1;')).toMatchObject({ text: '2' });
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
    expect(one('[1,2]];')).toEqual({ kind: 'error', text: 'Syntax error, `]` unexpected' });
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

  it('plot devolve o gráfico amostrado; atribuído com : não mostra nada', () => {
    expect(one('plot(sin(x), x=0..1);')).toMatchObject({ kind: 'plot', plot: { animated: false, frames: [{ dim: 2 }] } });
    expect(run('p := plot(x, x=0..1):')).toEqual([]);
    expect(one('1+1;')).toMatchObject({ text: '2' });
  });

  it('erro ao montar um gráfico interrompe o grupo', () => {
    expect(run('plot(x, x=a..b); 1+1;')).toEqual([{ kind: 'error', text: 'Error, (in plot) the range must be numeric' }]);
  });

  it('dsolve numérico: procedimento como no Maple, valores pelo RK45 do Giac', () => {
    expect(one('sol := dsolve({diff(x(t),t)=-x(t), x(0)=1}, x(t), numeric);')).toEqual({ kind: 'code', text: 'sol := proc(rkf45_x) ... end proc' });
    expect(one('rhs(sol(1)[2]);')).toMatchObject({ text: '0.3678794412' });
    expect(one('sol(-1);')).toMatchObject({ kind: 'math' }); // sem o aviso "time reversal"
  });

  it('rastreia o desfecho de cada instrução', () => {
    const traces: unknown[] = [];
    engine.evaluate('t1:=2: t1+1; x+; nunca;', (t) => traces.push(t));
    expect(traces).toEqual([
      { code: 't1:=2', outcome: 'ok', result: '2' },
      { code: 't1+1', outcome: 'ok', result: '3' },
      { code: 'x+', outcome: 'error', message: 'Syntax error, `;` unexpected' },
    ]);
  });

  it('opção implicitTerminator aceita instrução sem terminador (Maple moderno)', async () => {
    const lenient = new Engine(await loadGiacNode(), { implicitTerminator: true });
    expect(lenient.evaluate('w1:=5: w1+1')).toEqual([{ kind: 'math', latex: '6', text: '6' }]);
  });
});

describe('Engine: saída impressa', () => {
  it('printf dentro de laço sai linha a linha, antes do resultado', () => {
    const out = run('for k from 1 to 3 do if k mod 2 = 1 then printf("%d %g\\n", k, k/4) fi od: 7;');
    expect(out).toEqual([
      { kind: 'text', text: '1 0.25' },
      { kind: 'text', text: '3 0.75' },
      expect.objectContaining({ kind: 'math', text: '7' }),
    ]);
  });

  it('printf dentro de procedimento e antes de um erro', () => {
    const out = run('f := proc(x) printf("x=%a\\n", x); x^2 end proc: f(3); error "parou";');
    expect(out.map((o) => o.kind)).toEqual(['text', 'math', 'error']);
    expect(out[0]).toEqual({ kind: 'text', text: 'x=3' });
  });

  it('lprint em forma linear com os nomes do Maple', () => {
    expect(run('Gamma[1] := 2: lprint(Gamma[1]*x, epsilon, GAMMA(t));')).toEqual([{ kind: 'text', text: '2*x, epsilon, GAMMA(t)' }]);
  });
});

describe('Engine: avaliação completa no nível de cima', () => {
  it('expressão guardada antes enxerga atribuição feita depois', () => {
    engine.evaluate('restart;');
    expect(run('a:=b+1: b:=5: a; c:=a+1: b:=10: c; a;').map((o) => (o as { text: string }).text)).toEqual(['6', '7', '11']);
  });

  it("x := 'x' desatribui", () => {
    engine.evaluate('restart;');
    expect(run("x:=3: x:='x': x;").map((o) => (o as { text: string }).text)).toEqual(['x']);
  });

  it('erro de sintaxe aponta o código do usuário', () => {
    expect(one('x+;')).toEqual({ kind: 'error', text: 'Syntax error, `;` unexpected' });
  });
});
