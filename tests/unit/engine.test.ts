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

  // o Giac original tratava x e t sem valor como a identidade: x(t+h) dava t+h, sem aviso
  it('x e t sem valor são funções como as outras (patch em build-giac.sh)', () => {
    run('restart;');
    for (const [src, text] of [
      ['x(0);', 'x(0)'],
      ['t(1);', 't(1)'],
      ['x(Pi);', 'x(Pi)'],
      ['x(t+1) - x(t);', '-(x(t))+x(t+1)'],
      ['subs(t=0, x(t));', 'x(0)'],
      ['ic := x(0)=1;', 'ic := x(0)=1'],
    ]) {
      expect(one(src)).toMatchObject({ text });
    }
    // com valor, aplicar continua valendo
    expect(run('x := s -> s^2: x(3);').at(-1)).toMatchObject({ text: '9' });
    run('restart;');
  });

  // o Giac original não desfazia a sequência numa lista passada direto a uma chamada: o
  // procedimento via um elemento só e calculava errado, sem aviso
  it('sequência numa lista passada a um procedimento se desfaz (patch em build-giac.sh)', () => {
    run('restart;');
    run('soma := proc(L) local s, k; s := 0; for k in L do s := s + k od; s end:');
    run('n := L -> nops(L): id := L -> L: tres := (a, b, c) -> [a, b, c]:');
    for (const [src, text] of [
      ['soma([seq(i, i=1..4)]);', '10'],
      ['L := [1,2,3]: soma([op(L)]);', '6'],
      ['soma([$1..4]);', '10'],
      ['soma([0, seq(i, i=1..4), 5]);', '15'],
      ['soma({seq(i, i=1..4)});', '10'],
      ['n([op([])]);', '0'],
      ['n([solve(y^2=1, y)]);', '2'],
      ['id([[seq(i, i=1..2)], [seq(i, i=3..4)]]);', '[[1,2],[3,4]]'],
      // um item só que é uma lista continua um item
      ['n([op([[p, q]])]);', '1'],
      ['id([seq(i, i=1..0)]);', '[]'],
      // no conjunto, os repetidos somem
      ['p := q: n({p, q});', '1'],
      ['tres([seq(i, i=1..2)], {op([c, d])}, 3);', '[[1,2],{c,d},3]'],
      ['g([seq(i, i=1..3)]);', 'g([1,2,3])'],
      // auxiliares da camada de compatibilidade recebem listas: também se beneficiam
      ['eqs := p1=1, p2=2: assign(eqs): p1+p2;', '3'],
      ['s := 1, 2: printf("%d %d", s);', '1 2'],
    ]) {
      expect(run(src).at(-1), src).toMatchObject({ text });
    }
    run('restart;');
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
  });

  // o Giac fecharia o que falta e calcularia outra expressão
  it('parênteses sem par: o erro diz o que falta ou sobra, e nada é calculado', () => {
    const error = (text: string) => ({ kind: 'error', text });
    expect(one('Int(exp(-x^2, x=-infinity..infinity)')).toEqual(error('Syntax error, missing 1 `)`'));
    expect(one('Int(exp(-x^2, x=-infinity..infinity);')).toEqual(error('Syntax error, missing 1 `)`'));
    expect(one('(x+1));')).toEqual(error('Syntax error, 1 extra `)`'));
    expect(engine.evaluate('f((1', undefined, { implicitTerminator: false })).toEqual([error('Syntax error, missing 2 `)`')]);
    // as instruções anteriores do grupo são executadas; as seguintes, não
    expect(run('br1:=1; br2:=(2; br3:=3;').map((o) => (o as { text: string }).text)).toEqual(['br1 := 1', 'Syntax error, missing 1 `)`']);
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

  it('plot calcula Sum, Int e Product (formas inertes), como o Maple', () => {
    const ys = (code: string): (number | null)[] => {
      const o = one(code);
      if (o.kind !== 'plot') throw new Error(`não é gráfico: ${JSON.stringify(o)}`);
      const c = o.plot.frames[0]!.curves[0]!;
      if (!('xy' in c)) throw new Error('curva sem pontos');
      return c.xy.filter((_, i) => i % 2 === 1);
    };
    // 1/N*Sum(cos(n*w*Tr), n=0..N-1) ao quadrado: vale 1 em w=0
    const sum = ys('N := 3: Eq := 1/N*Sum(cos(n*w), n=0..N-1): plot(Eq^2, w=0..1, numpoints=20);');
    expect(sum.every((y) => y !== null && Number.isFinite(y))).toBe(true);
    expect(sum[0]).toBeCloseTo(1, 6);
    const direct = ys('plot(Sum(k*x, k=1..3), x=0..1, numpoints=10);');
    expect(direct.at(-1)).toBeCloseTo(6, 6);
    expect(ys('plot(Int(t, t=0..x), x=0..2, numpoints=10);').at(-1)).toBeCloseTo(2, 6);
    expect(ys('plot(Product(k + x, k=1..2), x=0..1, numpoints=10);').at(-1)).toBeCloseTo(6, 6);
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

  it('print de um gráfico desenha o gráfico, também dentro de um laço', () => {
    const shown = (src: string) => run(`restart; ${src}`).map((o) => (o.kind === 'plot' ? 'gráfico' : 'text' in o ? o.text : o.kind));
    expect(shown('for k to 2 do print(plot(x^k, x=0..1)) od:')).toEqual(['gráfico', 'gráfico']);
    // gráfico guardado antes: sai durante o laço
    expect(shown('p := plot(x, x=0..1): for k to 2 do print(p) od:')).toEqual(['gráfico', 'gráfico']);
    expect(shown('p := plot(x, x=0..1): print("a", p, 3);')).toEqual(['"a"', 'gráfico', '3']);
    expect(shown('print(plot3d(x*y, x=0..1, y=0..1));')).toEqual(['gráfico']);
    const [first, second] = run('restart; for k to 2 do print(plot(k*x, x=0..1)) od:');
    expect(first.kind === 'plot' && second.kind === 'plot' && first.plot !== second.plot).toBe(true);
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

describe('Engine: saídas durante o cálculo', () => {
  /** Cada chamada de `progress` e as saídas devolvidas no final. */
  const live = (src: string) => {
    const steps: string[][] = [];
    const text = (o: Output) => ('text' in o ? o.text : o.kind);
    const outputs = engine.evaluate(`restart; ${src}`, undefined, undefined, (added) => steps.push(added.map(text)));
    const all = outputs.map(text);
    // o que foi mostrado no caminho é o começo da lista final
    expect(steps.flat()).toEqual(all.slice(0, steps.flat().length));
    return { steps, all };
  };

  it('cada linha de printf, print e lprint num laço sai na hora', () => {
    expect(live('for k to 3 do printf("k=%d\\n", k) od:').steps).toEqual([['k=1'], ['k=2'], ['k=3']]);
    expect(live('for k to 2 do print(k^2); lprint(k) od:').steps).toEqual([['1'], ['1'], ['4'], ['2']]);
  });

  it('chega durante o caseval, não depois dele', async () => {
    const giac = await loadGiacNode();
    const log: string[] = [];
    const spy = new Engine({
      caseval: (cmd) => {
        const r = giac.caseval(cmd);
        if (cmd.includes('for ')) log.push('fim do laço');
        return r;
      },
      takeLog: () => giac.takeLog(),
      watchLog: (w) => giac.watchLog(w),
      writeFile: (p, t) => giac.writeFile(p, t),
    });
    log.length = 0; // as definições da inicialização também têm laços
    spy.evaluate('for k to 2 do printf("%d\\n", k) od:', undefined, undefined, (added) => log.push((added[0] as { text: string }).text));
    expect(log).toEqual(['1', '2', 'fim do laço']);
  });

  it('linha de printf só aparece quando termina', () => {
    const { steps, all } = live('for k to 3 do printf("%d ", k) od: printf("fim\\n"):');
    expect(all).toEqual(['1 2 3 fim']);
    expect(steps).toEqual([['1 2 3 fim']]);
  });

  it('o resultado de cada instrução aparece antes da seguinte', () => {
    expect(live('a:=1; b:=2;').steps).toEqual([['a := 1'], ['b := 2']]);
  });

  it('strings com aspas, quebras de linha e colchetes chegam inteiras', () => {
    expect(live('printf("%s|\\n", "a\\"b\\n[c]\\n"):').all).toEqual(['a"b', '[c]', '|']);
    expect(live('lprint("x]\\ny", "z"):').all).toEqual(['"x]\ny", "z"']);
  });

  it('o que foi impresso antes de um erro fica', () => {
    const { steps, all } = live('for k to 3 do printf("%d\\n", k); if k=2 then error "parou" fi od:');
    expect(steps[0]).toEqual(['1']);
    expect(all).toEqual(['1', '2', 'Error, parou']);
  });

  it('depois de um gráfico, o impresso espera o fim da instrução e mantém a ordem', () => {
    const outputs = engine.evaluate('restart; f := proc() printf("antes\\n"); writedata(terminal, [[1]]); printf("depois\\n") end proc: f():');
    expect(outputs.map((o) => ('text' in o ? o.text : o.kind))).toEqual(['antes', '1.0', 'depois']);
  });

  it('variáveis com os nomes usados pelo auxiliar de impressão', () => {
    expect(live('L:=5: r:=7: lprint(L, r): printf("%a\\n", L+r):').all).toEqual(['5, 7', '12']);
  });

  // O Maple guarda os produtos pela posição interna dos nomes: na prática, a ordem de digitação
  it('fatores de um produto na ordem em que os nomes apareceram', () => {
    engine.evaluate('restart;');
    const latex = (src: string) => (one(src) as { latex: string }).latex;
    expect(latex('q := m*g*h1 = m*g*h2 + mu*m*g*d;')).toBe('q\\mathrel{:=}m\\,g\\,\\mathit{h1}=m\\,g\\,\\mu\\,d+m\\,g\\,\\mathit{h2}');
    // o `text` (copiar) segue a ordem do Giac
    expect(one('g*h1*m;')).toMatchObject({ text: 'g*h1*m', latex: 'm\\,g\\,\\mathit{h1}' });
    // restart esquece a ordem
    engine.evaluate('restart;');
    expect(latex('g*h1*m;')).toBe('g\\,\\mathit{h1}\\,m');
  });

  // O Giac não lê `if (a)=b then` ("Syntax error, `then` unexpected"): a condição ganha parênteses
  it('condição de if e while que começa com parêntese e continua depois dele', () => {
    run('restart;');
    run('if (7 mod 2)=1 then r:=10 else r:=20 end if:');
    expect(one('r;')).toMatchObject({ text: '10' });
    run('if (a)=b then r:=1 elif (3 mod 3)=0 and 1=1 then r:=2 else r:=3 end if:');
    expect(one('r;')).toMatchObject({ text: '2' });
    run('k:=0: while (k mod 7)<>6 do k:=k+1 end do:');
    expect(one('k;')).toMatchObject({ text: '6' });
    run('for i from -2 to 2 do if (i mod 1)=0 then A[i+3,1]:=i; end if; end do;');
    expect(one('A[5,1];')).toMatchObject({ text: '2' });
  });
});

describe('tabelas como no Maple', () => {
  it('o nome de uma tabela responde só com o nome; print e atribuição mostram o conteúdo', () => {
    const texts = run('a := table([1=7, 2=5]); a; print(a);').map((o) => ('text' in o ? o.text : ''));
    expect(texts).toEqual(['a := table([1 = 7, 2 = 5])', 'a', 'table([1 = 7, 2 = 5])']);
  });

  it('tabela vazia', () => {
    expect(run('b := table(); print(b);').map((o) => ('text' in o ? o.text : ''))).toEqual(['b := table([])', 'table([])']);
  });
});

// patch do lexer (scripts/giac-wasm/build-giac.sh)
describe('`..` e `#` dentro de textos', () => {
  let engine: Engine;
  beforeAll(async () => {
    engine = new Engine(await loadGiacNode(), { implicitTerminator: true });
  });
  const run = (src: string) => engine.evaluate(src).map((o) => ('text' in o ? o.text : o.kind));

  it('o texto não ganha espaço', () => {
    expect(run('printf("Aguarde...\\n");')).toEqual(['Aguarde...']);
    expect(run('"../a..b";')).toEqual(['"../a..b"']);
    expect(run('printf("item #%d\\n", 3);')).toEqual(['item #3']);
    expect(run('"a # b";')).toEqual(['"a # b"']);
  });
  it('fora dos textos, o `#` continua sendo comentário', () => {
    expect(run('seq(i, i=1..2); # "aspas" e ..')).toEqual(['1,2']);
    expect(run('x := 1: # um\nx + 1;')).toEqual(['2']);
  });
  it('fora dos textos, os intervalos continuam valendo', () => {
    expect(run('seq(i, i=1..3);')).toEqual(['1,2,3']);
    expect(run('s := "c:\\\\": seq(i, i=1..2);')).toEqual(['1,2']);
    expect(run('t := "\\"": seq(i, i=1..2);')).toEqual(['1,2']);
    expect(run('# um "comentário\nseq(i, i=1..2);')).toEqual(['1,2']);
  });
});
