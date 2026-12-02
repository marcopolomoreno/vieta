/**
 * Shims da biblioteca principal: nomes protegidos, funções com outro nome no Giac e
 * reescritas de chamadas (`seq(f, v in L)`, `solve` com conjunto de incógnitas).
 */
import { MAPLE_PACKAGES } from '../maple-names';
import { loadOrthopoly } from './orthopoly';
import { matchGroup, skipBlank, tokenize } from '../tokens';
import { ADDALL, DESUM, HELPER_PREFIX, INERT_SUM, PRANGE, PROTECT_SUFFIX, RANGE, type Shim, SUM_INDEX, UNSEQ, BRANCH } from './types';

/**
 * Nomes livres no Maple (símbolos comuns em física) mas reservados no Giac: lá não se pode
 * atribuir nem indexar (`Gamma[12] := 2.5` falha), ou o nome já tem valor (`epsilon` é a
 * tolerância numérica, `pi` vira `Pi`). Ficam de fora nomes que também são funções no Maple
 * (`Beta`, `Zeta`, `col`, `diag`…) e nomes de tipo (`real`, `range`).
 */
const PROTECTED: [string, string, string][] = [
  ['Gamma', 'Gamma[12]:=2.5; Gamma[12];', '2.5'],
  ['Phi', 'Phi:=3: Phi^2;', '9'],
  ['Eta', 'Eta:=2: Eta+1;', '3'],
  ['epsilon', 'epsilon;', 'epsilon'],
  ['pi', 'pi;', 'pi'],
  ['step', 'step:=0.5: 2*step;', '1.0'],
  ['size', 'size:=4: size^2;', '16'],
  ['id', 'id:=7: id;', '7'],
  ['ker', 'ker:=1: ker;', '1'],
  ['inv', 'inv:=1: inv;', '1'],
  ['ans', 'ans:=42: ans;', '42'],
  ['arg', 'arg:=3: arg+1;', '4'],
];

const protectedShims: Shim[] = PROTECTED.map(([name, input, output]) => ({
  maple: name,
  giac: name + PROTECT_SUFFIX,
  examples: [[input, output]],
}));

/**
 * `seq(f, v in L)` → `seq(f, v = [op(L)])`: o Giac 1.9 só aceita a forma com `=`, e só no seq.
 * `add`/`mul` com `in` viram a soma/produto da lista gerada pelo seq.
 */
function inForm(fn: 'seq' | 'add' | 'mul') {
  return (args: string[]): string | null => {
    if (args.length !== 2) return null;
    const m = /^(\s*[A-Za-z_][A-Za-z0-9_]*)\s+in\s+([\s\S]+)$/.exec(args[1]);
    if (!m) return null;
    const seq = `seq(${args[0]},${m[1]}=[op(${m[2].trim()})])`;
    return fn === 'seq' ? seq : `${fn}([${seq}])`;
  };
}

/**
 * O `op` de uma lista com um item e o `seq` de uma volta devolvem no Giac uma sequência de um
 * elemento, que `int`, `factor` e outros tratam como lista (`int(op([y^2]), y)` dava
 * `[y^3/3]`). A chamada passa por `calc_unseq([...])`, que devolve o elemento sozinho; o
 * pós-processador desfaz o embrulho na saída (procedimentos exibidos).
 */
const unseq = (call: string) => `${UNSEQ}([${call}])`;

/** `i = intervalo` (de `seq`, `add` e `mul`), separado em nome e valor; listas e conjuntos não. */
const INDEXED_RANGE = /^(\s*[A-Za-z_]\w*\s*=)(?!\s*[[{])([\s\S]+)$/;

/**
 * No Maple, `seq` com um intervalo que anda no sentido errado (`k = 1..0`, ou passo negativo
 * em `1..5`) não dá nada; o Giac conta para trás (`1, 0`). O intervalo passa por `calc_rng`,
 * que nesse caso o troca por uma lista vazia e devolve qualquer outra coisa como veio.
 */
function guardRange(args: string[]): string[] {
  const guard = (range: string, step = '1') => `${RANGE}(${range},${step})`;
  // seq(a..b)
  if (args.length === 1) return args[0].includes('..') ? [guard(args[0])] : args;
  // seq(f, i = a..b) e seq(f, i = a..b, passo); listas e conjuntos passam direto
  const m = INDEXED_RANGE.exec(args[1] ?? '');
  return m ? [args[0], m[1] + guard(m[2], args[2]), ...args.slice(2)] : args;
}

/**
 * No Maple, `add` e `mul` num intervalo invertido valem 0 e 1; o Giac segue a convenção do
 * `sum` (`add(k, k=5..1)` dava -9). O intervalo passa por `calc_prng`, que nesse caso o troca
 * por `1..0`. O `sum` e o `product` ficam como estão: no Maple também seguem essa convenção.
 *
 * O `mul` do Giac avalia a expressão antes de dar valor ao índice (`k := 7: mul(k, k=1..3)`
 * dava 343, e com um local `j` dava erro), então no intervalo quem calcula é o `product`, que
 * substitui o índice primeiro. O pós-processador devolve o nome `mul`.
 */
function accumulate(fn: 'add' | 'mul') {
  return (args: string[]): string | null => {
    const listed = inForm(fn)(args);
    if (listed !== null || args.length !== 2) return listed;
    const m = INDEXED_RANGE.exec(args[1]);
    const giac = fn === 'mul' ? 'product' : fn;
    return m ? `${giac}(${args[0]},${m[1]}${PRANGE}(${m[2]}))` : null;
  };
}

/**
 * `unassign('x', 'W[dc]')` → `purge`. No Giac a tabela continua existindo depois de apagar a
 * última entrada, e numa tabela toda entrada ausente vale 0 (no Maple fica `W[ab]`); por isso
 * a tabela vazia também é apagada. Os nomes vão como strings para o auxiliar (`purge` precisa
 * do nome sem avaliar, e a instrução inteira é avaliada com `eval`).
 */
function unassign(args: string[]): string | null {
  if (args.length === 0) return null;
  const names = args.map((a) => a.trim().replace(/^'([\s\S]*)'$/, '$1').trim());
  const items = names.map((a) => {
    const table = /^([A-Za-z_][A-Za-z0-9_]*)\s*\[/.exec(a)?.[1] ?? '';
    // sem espaços, para bater com o símbolo `W[dc]` criado nas leituras
    return `[${JSON.stringify(table ? a.replace(/\s+/g, '') : a)},"${table}"]`;
  });
  // um nome simples leva o purge aqui fora: dentro de um proc as hipóteses (`assume`) ficariam
  const simple = names.every((a) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(a));
  if (simple) return `${HELPER_PREFIX}quiet([${names.map((a) => `purge(${a})`).join(',')}])`;
  return `${HELPER_PREFIX}unassign([${items.join(',')}])`;
}

/**
 * `assign` com uma função no lado esquerdo (`u(t) = ...`, como sai do `dsolve`): o Giac criava
 * uma tabela em vez de definir `u(t)`. Aqui vira a função `t -> ...`, a mesma coisa que o
 * `u(t) := ...` faz; o resto segue para o `assign` do Giac. Como no Maple, não devolve nada.
 * As funções são definidas primeiro: numa solução numérica (`[t = 1, u(t) = ...]`) o `t`
 * ainda precisa estar livre. O `unapply` vai montado em texto: chamado direto, ele usaria o
 * nome do local do auxiliar, e não o `t`, como variável.
 */
const ASSIGN_DEFINE = `${HELPER_PREFIX}names := proc(${HELPER_PREFIX}vl) local ${HELPER_PREFIX}vo, ${HELPER_PREFIX}vx, ${HELPER_PREFIX}vr, ${HELPER_PREFIX}vk;
      # f(x, y) → [f, x, y]: com mais de um argumento o op devolve [f, sequência]
      ${HELPER_PREFIX}vo := [op(${HELPER_PREFIX}vl)];
      ${HELPER_PREFIX}vx := ${HELPER_PREFIX}vo[2];
      if type(${HELPER_PREFIX}vx) <> DOM_LIST then return ${HELPER_PREFIX}vo fi;
      ${HELPER_PREFIX}vr := [${HELPER_PREFIX}vo[1]];
      for ${HELPER_PREFIX}vk from 1 to size(${HELPER_PREFIX}vx) do ${HELPER_PREFIX}vr := [op(${HELPER_PREFIX}vr), ${HELPER_PREFIX}vx[${HELPER_PREFIX}vk]] od;
      ${HELPER_PREFIX}vr end proc;
    ${HELPER_PREFIX}isapp := proc(${HELPER_PREFIX}ve) local ${HELPER_PREFIX}vl, ${HELPER_PREFIX}vo, ${HELPER_PREFIX}vk;
      if string(sommet(${HELPER_PREFIX}ve)) <> string(sommet(1=2)) then return 0 fi;
      ${HELPER_PREFIX}vl := lhs(${HELPER_PREFIX}ve);
      if string(sommet(${HELPER_PREFIX}vl)) <> "'of'" then return 0 fi;
      for ${HELPER_PREFIX}vo in ${HELPER_PREFIX}names(${HELPER_PREFIX}vl) do
        if type(${HELPER_PREFIX}vo) <> DOM_IDENT then return 0 fi
      od;
      1 end proc;
    ${HELPER_PREFIX}defun := proc(${HELPER_PREFIX}ve) global ${HELPER_PREFIX}fval; local ${HELPER_PREFIX}vo, ${HELPER_PREFIX}vs, ${HELPER_PREFIX}vk;
      ${HELPER_PREFIX}vo := ${HELPER_PREFIX}names(lhs(${HELPER_PREFIX}ve));
      ${HELPER_PREFIX}fval := rhs(${HELPER_PREFIX}ve);
      if has(${HELPER_PREFIX}fval, ${HELPER_PREFIX}vo[1]) then error "(in assign) recursive assignment" fi;
      ${HELPER_PREFIX}vs := string(${HELPER_PREFIX}vo[2]);
      for ${HELPER_PREFIX}vk from 3 to size(${HELPER_PREFIX}vo) do ${HELPER_PREFIX}vs := cat(${HELPER_PREFIX}vs, ",", string(${HELPER_PREFIX}vo[${HELPER_PREFIX}vk])) od;
      expr(cat(string(${HELPER_PREFIX}vo[1]), ":=unapply(${HELPER_PREFIX}fval,", ${HELPER_PREFIX}vs, ")"));
      NULL end proc;
    ${HELPER_PREFIX}assign := proc(${HELPER_PREFIX}va) local ${HELPER_PREFIX}vi, ${HELPER_PREFIX}vr, ${HELPER_PREFIX}ve, ${HELPER_PREFIX}vl, ${HELPER_PREFIX}vn;
      ${HELPER_PREFIX}vi := ${HELPER_PREFIX}va;
      # assign(nome, valor)
      if size(${HELPER_PREFIX}va) = 2 then
        if type(${HELPER_PREFIX}va[1]) <> DOM_LIST and string(sommet(${HELPER_PREFIX}va[1])) <> string(sommet(1=2)) then
          ${HELPER_PREFIX}vi := [${HELPER_PREFIX}va[1] = ${HELPER_PREFIX}va[2]] fi
      fi;
      ${HELPER_PREFIX}vr := [];
      for ${HELPER_PREFIX}ve in ${HELPER_PREFIX}vi do
        if type(${HELPER_PREFIX}ve) = DOM_LIST then ${HELPER_PREFIX}vr := [op(${HELPER_PREFIX}vr), op(${HELPER_PREFIX}ve)] else ${HELPER_PREFIX}vr := [op(${HELPER_PREFIX}vr), ${HELPER_PREFIX}ve] fi
      od;
      # nome que já tem valor é erro, como no Maple; o lado esquerdo chega aqui sem avaliar
      for ${HELPER_PREFIX}ve in ${HELPER_PREFIX}vr do
        if string(sommet(${HELPER_PREFIX}ve)) = string(sommet(1=2)) then
          ${HELPER_PREFIX}vl := lhs(${HELPER_PREFIX}ve);
          if type(${HELPER_PREFIX}vl) = DOM_IDENT then
            if string(eval(${HELPER_PREFIX}vl)) <> string(${HELPER_PREFIX}vl) then error "(in assign) invalid arguments" fi
          fi
        fi
      od;
      ${HELPER_PREFIX}vn := [];
      for ${HELPER_PREFIX}ve in ${HELPER_PREFIX}vr do
        if ${HELPER_PREFIX}isapp(${HELPER_PREFIX}ve) = 1 then ${HELPER_PREFIX}defun(${HELPER_PREFIX}ve) else ${HELPER_PREFIX}vn := [op(${HELPER_PREFIX}vn), ${HELPER_PREFIX}ve] fi
      od;
      for ${HELPER_PREFIX}ve in ${HELPER_PREFIX}vn do assign(${HELPER_PREFIX}ve) od;
      NULL end proc`;

/** Opções do `simplify` do Maple: escolhem as regras a aplicar (o Giac aplica as dele). */
// `size` chega aqui já com o sufixo dos nomes protegidos
const SIMPLIFY_OPTIONS = new Set(['trig', 'radical', 'power', 'exp', 'ln', 'sqrt', `size${PROTECT_SUFFIX}`, 'symbolic', 'assume']);

/**
 * `simplify(e, trig)`: o Giac devolvia a sequência `e, trig`. As opções saem; `symbolic` (e
 * `assume=positive`) trata raízes e módulos como se tudo fosse positivo. Relações num conjunto
 * (`simplify(e, {a^2 = b})`) seguem para o Giac.
 */
function simplify(args: string[]): string | null {
  const options = args.slice(1).map((a) => a.trim());
  if (options.length === 0 || !options.every((o) => SIMPLIFY_OPTIONS.has(o.split('=')[0].trim()))) return null;
  const positive = options.some((o) => o === 'symbolic' || /^assume\s*=\s*positive$/.test(o));
  return positive ? `${HELPER_PREFIX}symbolic(${args[0]})` : `simplify(${args[0]})`;
}

const desummed = (e: string) => `${DESUM}(${e},0)`;
/** `nome(...)` e nada mais. */
const isApplication = (s: string) => {
  const tokens = tokenize(s.trim());
  const open = skipBlank(tokens, 1);
  return tokens[0]?.kind === 'name' && tokens[open]?.text === '(' && matchGroup(tokens, open)?.close === tokens.length - 1;
};

const isSet = (s: string) => /^\s*\{[\s\S]*\}\s*$/.test(s);

export const CORE: Shim[] = [
  ...protectedShims,

  {
    maple: 'with',
    // os shims já estão ativos; with responde com a lista do pacote, como o Maple, e só no
    // orthopoly há nomes a ligar (`Shim.loaded`)
    native: (args) => {
      const pkg = args[0]?.trim() ?? '';
      const exports = MAPLE_PACKAGES.get(pkg);
      if (!exports) return { error: `Error, (in with) invalid argument, ${pkg}` };
      const names = args.length === 1 ? exports : args.slice(1).map((a) => a.trim());
      const missing = names.find((n) => !exports.includes(n));
      if (missing) return { error: `Error, (in with) ${missing} is not exported by ${pkg}` };
      return { result: `[${names.join(', ')}]`, ...(pkg === 'orthopoly' ? { load: loadOrthopoly(names) } : {}) };
    },
    examples: [
      ['with(student, trapezoid);', '[trapezoid]'],
      ['with(orthopoly);', '[G, H, L, P, T, U]'],
      // sem with, ou fora da lista pedida, o nome continua sendo do usuário
      ['P(2, x);', 'P(2,x)'],
      ['with(orthopoly, T): T(2, x), P(2, x);', '2*x^2-1,P(2,x)'],
      ['orthopoly[P](2, x), P(2, x);', '3/2*x^2-1/2,P(2,x)'],
      ['f := orthopoly[P]: f(2, x);', '3/2*x^2-1/2'],
      ['with(orthopoly): restart: P(2, x);', 'P(2,x)'],
    ],
  },

  {
    maple: 'infinity',
    // no Giac, `infinity` é o infinito sem sinal: integrais e limites davam `undef`
    giac: 'plus_inf',
    examples: [
      ['infinity, -infinity, [infinity, x=-infinity];', 'infinity,-infinity,[infinity,x=(-infinity)]'],
      ['int(exp(-x^2), x=-infinity..infinity);', 'sqrt(Pi)'],
      ['int(x^2*exp(-x), x=0..infinity);', '2'],
      ['limit(exp(-x), x=infinity), limit(x^2, x=-infinity);', '0,infinity'],
      ['Int(exp(-x), x=0..infinity): value(%);', '1'],
      ['Int(exp(-x^2), x=-infinity..infinity): evalf(%);', '1.772453851'],
      ['Sum(1/k^2, k=1..infinity);', 'Sum(1/k^2,k=(1 .. infinity))'],
      ['if 5 < infinity then 1 else 0 fi;', '1'],
      ['Int(f(x), x=0..infinity);', 'Int(f(x),x=(0 .. infinity))'],
      ['limit(1/x, x=0), limit(1/x, x=0, right), limit(1/x, x=0, left);', 'undefined,infinity,-infinity'],
    ],
    note: 'o infinito sem sinal do Giac (`1/0`, `limit(1/x, x=0)`) aparece como undefined; em `1/0` o Maple dá erro',
  },

  {
    maple: 'Re',
    giac: 're',
    examples: [['Re(3+4*I);', '3'], ['Re(evalf(exp(I)));', '0.5403023059']],
    note: 'o Giac trata os nomes como reais: Re(a+I*b) = a',
  },
  { maple: 'Im', giac: 'im', examples: [['Im(3+4*I);', '4']] },
  {
    maple: 'conjugate',
    giac: 'conj',
    // recebe as entradas de `conjugate(z) := w` (ver `compat/remember.ts`)
    define: `${HELPER_PREFIX}conjugate := proc(${HELPER_PREFIX}ra) return conj(${HELPER_PREFIX}ra) end proc;`,
    examples: [['conjugate(2+3*I);', '2-3*I'], ['conjugate(z) := w: conjugate(z), conjugate(2*I);', 'w,-2*I']],
    note: 'o Giac trata os nomes como reais: conjugate(x+I*y) = x-I*y (o Maple deixa conjugate(x) indicado)',
  },
  {
    // O Giac devolve um inteiro como veio (`factor(360)` → 360); o Maple o decompõe em primos
    // (primos, ±1 e 0 ficam como estão). Um procedimento reavaliaria o produto, então a escolha
    // é um `ifte` que o engine reconhece como fatoração (`isFactorization`). Só com argumento
    // simples (números e nomes), que se pode avaliar duas vezes sem efeito.
    maple: 'factor',
    call: (a) => {
      if (a.length !== 1) return null;
      const n = a[0].trim();
      if (!/^[\w\s+\-*^().]+$/.test(n) || /\w\s*\(/.test(n)) return null;
      return `ifte(type(${n})==DOM_INT, ifte(abs(${n})<4 or isprime(${n}), ${n}, ifactor(${n})), factor(${n}))`;
    },
    examples: [
      ['factor(360);', '(2)^3*(3)^2*(5)'],
      ['factor(7);', '7'],
      ['factor(-12);', '-(2)^2*(3)'],
      ['factor(x^2-1);', '(x-1)*(x+1)'],
      ['n := 84: factor(n);', '(2)^2*(3)*(7)'],
      ['factor(2^10-1);', '(3)*(11)*(31)'],
      ['factor(x^4-1, I);', '(x+1)*(x-1)*(x+I)*(x-I)'],
    ],
  },
  {
    // O `expand` do Giac não abre `sin(x+y)`, `cos(2*x)` nem `exp(x+y)`; o do Maple abre.
    maple: 'expand',
    call: (a) => (a.length === 1 ? `${HELPER_PREFIX}expand(${a[0]})` : null),
    define: `${HELPER_PREFIX}expand := proc(${HELPER_PREFIX}xe) return expand(expexpand(trigexpand(${HELPER_PREFIX}xe))) end proc`,
    examples: [
      ['expand(sin(x+y));', 'cos(x)*sin(y)+cos(y)*sin(x)'],
      ['expand(cos(2*x));', '2*cos(x)^2-1'],
      ['expand(exp(x+y));', 'exp(x)*exp(y)'],
      ['expand((x+1)^3);', 'x^3+3*x^2+3*x+1'],
      ['expand((a+b)*(a-b));', 'a^2-b^2'],
    ],
  },
  {
    // O `collect` do Giac devolve a forma de Horner (`(y+3+(y+1)*x)*x`); o do Maple, os
    // coeficientes de cada potência (`(y+1)*x^2+(y+3)*x`). Só para uma incógnita simples e
    // polinômio; o resultado é conferido contra a expressão e, se não bater, vale o do Giac.
    maple: 'collect',
    call: (a) => (a.length === 2 ? `${HELPER_PREFIX}collect(${a[0]},${a[1]})` : null),
    define: `${HELPER_PREFIX}collect := proc(${HELPER_PREFIX}ce, ${HELPER_PREFIX}cv) local ${HELPER_PREFIX}cp, ${HELPER_PREFIX}cd, ${HELPER_PREFIX}ck, ${HELPER_PREFIX}cr, ${HELPER_PREFIX}cc;
      if type(${HELPER_PREFIX}cv)!=DOM_IDENT then return collect(${HELPER_PREFIX}ce, ${HELPER_PREFIX}cv) fi;
      ${HELPER_PREFIX}cp := expand(${HELPER_PREFIX}ce);
      ${HELPER_PREFIX}cd := degree(${HELPER_PREFIX}cp, ${HELPER_PREFIX}cv);
      if type(${HELPER_PREFIX}cd)!=DOM_INT or ${HELPER_PREFIX}cd<0 then return collect(${HELPER_PREFIX}ce, ${HELPER_PREFIX}cv) fi;
      ${HELPER_PREFIX}cr := 0;
      for ${HELPER_PREFIX}ck from ${HELPER_PREFIX}cd to 0 by -1 do
        ${HELPER_PREFIX}cc := coeff(${HELPER_PREFIX}cp, ${HELPER_PREFIX}cv, ${HELPER_PREFIX}ck);
        ${HELPER_PREFIX}cr := ${HELPER_PREFIX}cr + ${HELPER_PREFIX}cc * ${HELPER_PREFIX}cv^${HELPER_PREFIX}ck
      od;
      if expand(${HELPER_PREFIX}cr - ${HELPER_PREFIX}cp)!=0 then return collect(${HELPER_PREFIX}ce, ${HELPER_PREFIX}cv) fi;
      return ${HELPER_PREFIX}cr end proc`,
    examples: [
      ['collect(x^2*y+x*y+x^2+3*x, x);', 'x^2*(y+1)+x*(y+3)'],
      ['collect(a*x^3+b*x^3+x+c*x, x);', 'x^3*(a+b)+x*(c+1)'],
      ['collect(x*sin(x)+x*a+3*sin(x), sin(x));', 'a*x+sin(x)*(x+3)'],
      ['collect((x+1)^2, x);', 'x^2+2*x+1'],
    ],
  },
  { maple: 'GAMMA', giac: 'Gamma', examples: [['GAMMA(5);', '24'], ['GAMMA(1/2);', 'sqrt(Pi)']] },

  {
    maple: 'assign',
    call: (a) => (a.length > 0 ? `${HELPER_PREFIX}assign([${a.join(',')}])` : null),
    define: ASSIGN_DEFINE,
    examples: [
      ['assign({a=1, b=2}); a+b;', '3'],
      ['assign(a, 5); a;', '5'],
      ['assign([a=1, b=a+1]); a, b;', '1,2'],
      ['assign(x1=3, y1=4); x1*y1;', '12'],
      ['sol := solve({x+y=3, x-y=1}, {x,y}): assign(sol); x, y;', '2,1'],
      ['sol := solve({W[ab]+x=3, W[ab]-x=1}, {W[ab],x}): assign(sol); W[ab], x;', '2,1'],
      ['s := dsolve({diff(x(t),t)=-x(t), x(0)=2}, x(t)): assign(s): x(t), x(0), x(1);', '2*exp(-t),2,2/exp(1)'],
      [
        'sol := dsolve({diff(x(t),t)=y(t), diff(y(t),t)=-x(t), x(0)=1, y(0)=0}, {x(t), y(t)}): assign(sol); x(t), y(t), diff(x(t), t);',
        'cos(t),-sin(t),-sin(t)',
      ],
      ['assign(u(t)=a*t^2); u(t), u(3), u(s);', 'a*t^2,9*a,a*s^2'],
      ['assign(h(x,y)=x+10*y); h(1,2);', '21'],
      ['assign(c(t)=5); c(t), c(7);', '5,5'],
      ['assign([t=2, u(t)=t0+1]); t, u(0);', '2,t0+1'],
      ['assign(u(t)=t); unassign(\'u\'); u(t);', 'u(t)'],
      ['assign(u(t)=u(t)+1);', 'ERRO: Error, (in assign) recursive assignment'],
      ['x := 5: assign({x=7});', 'ERRO: Error, (in assign) invalid arguments'],
      ['a := 1: assign(a=1);', 'ERRO: Error, (in assign) invalid arguments'],
      ['sol := solve({x+y=3, x-y=1}, {x,y}): assign(sol): assign(sol); x;', '2'],
      ['s := dsolve(diff(x(t),t)=-x(t), x(t)): assign(s): assign(s): x(t);', '_C1*exp(-t)'],
      // como no Maple, assign não devolve nada: % continua sendo o resultado anterior
      ['7; assign(b=1); % + b;', '8'],
      ['f := proc() assign(zz=9) end: f(): zz;', '9'],
    ],
    note: 'depois de assign(u(t)=...), u(0) calcula o valor (no Maple 6 fica indicado)',
  },
  {
    maple: 'unassign',
    call: unassign,
    // "table(\n)" tem 8 caracteres: é a tabela vazia
    define: `${HELPER_PREFIX}unassign := proc(L) local k, t;
      for k from 1 to size(L) do
        expr(cat("purge(", L[k][1], ")")); t := L[k][2];
        if t <> "" then
          expr(cat("purge(\`", L[k][1], "\`)"));
          if type(expr(t))==DOM_MAP and length(string(expr(t)))<=8 then expr(cat("purge(", t, ")")) fi
        fi
      od; NULL end proc`,
    examples: [
      ["x:=3: unassign('x'): x;", 'x'],
      ["W[dc]:=5: unassign('W[dc]'): W[ab];", 'W[ab]'],
      ["W[dc]:=5: W[e]:=1: unassign('W[dc]'): W[e];", '1'],
      ["u:=1: v:=2: w:=3: unassign('u','v','w'): u, v, w;", 'u,v,w'],
      ["x:=2: W[dc]:=5: unassign('W[dc]', 'x'): W[ab], x;", 'W[ab],x'],
      ["assign({u(t)=t, v(t)=2*t}); unassign('u', 'v'); u(t), v(t);", 'u(t),v(t)'],
    ],
    note: 'numa tabela do Giac, entrada não atribuída vale 0 (no Maple fica indicada)',
  },

  // Formas inertes: no Giac, Int e Sum são int/sum adiados que se calculam na avaliação
  // seguinte (Int(x, x) mostrava x^2/2). Viram nomes que o Giac não conhece (Int__), ficam
  // indicadas e o impressor as desenha como no Maple. Diff e Limit já ficam indicadas no Giac.
  ...(['Int', 'Sum', 'Product'] as const).map((name): Shim => ({
    maple: name,
    giac: name + PROTECT_SUFFIX,
    examples: [[`${name}(x, x);`, `${name}(x,x)`]],
  })),
  {
    maple: 'value',
    call: (a) => (a.length === 1 ? `${HELPER_PREFIX}value(${a[0]}, 0)` : null),
    // troca as formas inertes pelas que calculam, pelo texto (subs não troca o nome da função)
    define: `${HELPER_PREFIX}addsum := proc(${HELPER_PREFIX}tf, ${HELPER_PREFIX}te, ${HELPER_PREFIX}tr) local ${HELPER_PREFIX}tg, ${HELPER_PREFIX}tj;
      ${HELPER_PREFIX}tg := unapply(${HELPER_PREFIX}te, ${SUM_INDEX});
      if ${HELPER_PREFIX}tf = 1 then return add(evalf(${HELPER_PREFIX}tg(${HELPER_PREFIX}tj)), ${HELPER_PREFIX}tj=rhs(${HELPER_PREFIX}tr)) fi;
      add(${HELPER_PREFIX}tg(${HELPER_PREFIX}tj), ${HELPER_PREFIX}tj=rhs(${HELPER_PREFIX}tr)) end proc;
    ${HELPER_PREFIX}desum := proc(${HELPER_PREFIX}ve, ${HELPER_PREFIX}vf) global ${INERT_SUM}, ${HELPER_PREFIX}vflag; local ${HELPER_PREFIX}vm, ${HELPER_PREFIX}vr;
      # numa equação passada direto, o parâmetro ainda tem os nomes: primeiro entram os valores
      ${HELPER_PREFIX}vm := eval(${HELPER_PREFIX}ve);
      if not has(${HELPER_PREFIX}vm, ${INERT_SUM}) then return ${HELPER_PREFIX}ve fi;
      ${HELPER_PREFIX}vflag := ${HELPER_PREFIX}vf;
      ${INERT_SUM} := (${HELPER_PREFIX}t1, ${HELPER_PREFIX}t2) -> ${HELPER_PREFIX}addsum(${HELPER_PREFIX}vflag, ${HELPER_PREFIX}t1, ${HELPER_PREFIX}t2);
      ${HELPER_PREFIX}vr := eval(${HELPER_PREFIX}vm);
      purge(${INERT_SUM});
      ${HELPER_PREFIX}vr end proc;
    ${HELPER_PREFIX}unert := proc(${HELPER_PREFIX}ve0, ${HELPER_PREFIX}vf) local ${HELPER_PREFIX}ve, ${HELPER_PREFIX}vs;
      ${HELPER_PREFIX}ve := ${HELPER_PREFIX}desum(${HELPER_PREFIX}ve0, ${HELPER_PREFIX}vf);
      if not (has(${HELPER_PREFIX}ve, Int__) or has(${HELPER_PREFIX}ve, Sum__) or has(${HELPER_PREFIX}ve, Product__) or has(${HELPER_PREFIX}ve, Diff) or has(${HELPER_PREFIX}ve, Limit)) then return ${HELPER_PREFIX}ve fi;
      ${HELPER_PREFIX}vs := string(${HELPER_PREFIX}ve);
      ${HELPER_PREFIX}vs := replace(${HELPER_PREFIX}vs, "Int__(", if ${HELPER_PREFIX}vf = 1 then "Int(" else "int(" fi);
      ${HELPER_PREFIX}vs := replace(replace(${HELPER_PREFIX}vs, "Sum__(", "sum("), "Product__(", "product(");
      ${HELPER_PREFIX}vs := replace(replace(${HELPER_PREFIX}vs, "Diff(", "diff("), "Limit(", "limit(");
      expr(${HELPER_PREFIX}vs) end proc;
    ${HELPER_PREFIX}value := proc(${HELPER_PREFIX}ve, ${HELPER_PREFIX}vf) ${HELPER_PREFIX}unert(${HELPER_PREFIX}ve, ${HELPER_PREFIX}vf) end proc`,
    examples: [
      ['value(abs(-3));', '3'],
      ['value(Int(x, x));', '1/2*x^2'],
      ['q := Int(x^2, x=0..1): value(q);', '1/3'],
      ['value(Sum(k, k=1..10));', '55'],
      ['value(Diff(sin(x), x));', 'cos(x)'],
    ],
  },
  {
    maple: 'evalf',
    // evalf(Int(...)) integra numericamente, como o Maple (Int do Giac + evalf)
    call: (a) => (a.length >= 1 ? `evalf(${[`${HELPER_PREFIX}unert(${a[0]}, 1)`, ...a.slice(1)].join(',')})` : null),
    examples: [
      ['evalf(Int(exp(-x^2), x=0..1));', '0.7468241328'],
      ['evalf(Pi, 20);', '3.1415926535897932385'],
      ['evalf(Sum(1/k^2, k=1..100));', '1.6349839'],
      // evalf[n](x) é evalf(x, n) (o índice vira o segundo argumento em `compat/preprocess.ts`)
      ['evalf[5](Pi);', '3.1416'],
      ['evalf[3](1/3);', '0.333'],
      ['f := x -> evalf[4](x): f(Pi);', '3.142'],
    ],
  },

  // sem efeito aqui, e sem saída: o Maple devolve o valor anterior da opção, e `gc()` nada
  ...['interface', 'kernelopts', 'gc'].map((name): Shim => ({
    maple: name,
    native: () => ({ result: '' }),
    call: () => 'NULL',
    examples: [
      [`${name}(${name === 'gc' ? '' : 'quiet=true'});`, ''],
      [`f := proc() ${name}(${name === 'gc' ? '' : 'quiet=true'}); 7 end: f();`, '7'],
    ],
  })),
  {
    // `argument` é o `arg` do Giac; sem trocar o nome em toda parte (`arg` é nome comum de variável)
    maple: 'argument',
    call: (a) => `arg(${a.join(',')})`,
    examples: [
      ['argument(-1);', 'Pi'],
      ['argument(I);', '1/2*Pi'],
    ],
  },
  {
    // convert(L, `+`) soma os elementos e convert(L, `*`) multiplica; os outros destinos seguem
    // para o convert do Giac
    maple: 'convert',
    call: (a) => {
      // `+` e `*` já chegam trocados pelos nomes que levam no Giac (`shims/predicates.ts`)
      const to = a[1]?.trim();
      const plus = `${HELPER_PREFIX}wplus`;
      if (a.length !== 2 || (to !== plus && to !== `${HELPER_PREFIX}wtimes`)) return null;
      return to === plus ? `${ADDALL}([${a[0]}])` : `${HELPER_PREFIX}mulall(${a[0]})`;
    },
    define: `${HELPER_PREFIX}mulall := proc(${HELPER_PREFIX}vl) local ${HELPER_PREFIX}vr, ${HELPER_PREFIX}vk;
      ${HELPER_PREFIX}vr := 1;
      for ${HELPER_PREFIX}vk from 1 to size(${HELPER_PREFIX}vl) do ${HELPER_PREFIX}vr := ${HELPER_PREFIX}vr * ${HELPER_PREFIX}vl[${HELPER_PREFIX}vk] od;
      ${HELPER_PREFIX}vr end proc`,
    examples: [
      ['convert([1, 2, 3, x], `+`);', 'x+6'],
      ['convert([2, 3, x], `*`);', '6*x'],
      ['convert([], `+`), convert([], `*`);', '0,1'],
      ['convert(a, `+`);', 'a'],
    ],
  },

  {
    maple: '`if`',
    // o ifte do Giac só avalia o ramo escolhido. Os ramos vão num auxiliar: assim podem ser
    // sequências ou NULL, e um ramo 0 não some do procedimento exibido (o Giac omite o else 0)
    call: (a) => (a.length === 3 ? `ifte(${a[0]},${BRANCH}([${a[1]}]),${BRANCH}([${a[2]}]))` : null),
    define: `${BRANCH} := proc(${HELPER_PREFIX}vb) ${UNSEQ}(${HELPER_PREFIX}vb) end proc`,
    examples: [
      ['`if`(1 < 2, sim, nao);', 'sim'],
      ['k := 0: `if`(k = 0, 5, 1/k);', '5'],
      ['f := n -> `if`(n <= 1, 1, n*f(n-1)): f(5);', '120'],
      ['seq(`if`(irem(k, 2) = 0, k, NULL), k=1..6);', '2,4,6'],
      ['[`if`(true, (a, b), c)];', '[a,b]'],
      ['g := x -> `if`(x < 0, -x, x): g(-3), g(4);', '3,4'],
      ['g := x -> `if`(x > 0, x, 0): g(-3), g(2);', '0,2'],
    ],
  },

  {
    maple: 'seq',
    call: (a) => unseq(inForm('seq')(a) ?? `seq(${guardRange(a).join(',')})`),
    // o elemento passa por um local: devolvido direto de calc_vl[1], continuaria sequência
    define: `${UNSEQ} := proc(${HELPER_PREFIX}vl) local ${HELPER_PREFIX}ve;
      if size(${HELPER_PREFIX}vl) = 1 then ${HELPER_PREFIX}ve := ${HELPER_PREFIX}vl[1]; return ${HELPER_PREFIX}ve fi;
      op(${HELPER_PREFIX}vl) end proc;
    ${RANGE} := proc(${HELPER_PREFIX}vr, ${HELPER_PREFIX}vs) local ${HELPER_PREFIX}vd;
      if string(sommet(${HELPER_PREFIX}vr)) <> string(sommet(1..2)) then return ${HELPER_PREFIX}vr fi;
      ${HELPER_PREFIX}vd := string(sign(evalf((right(${HELPER_PREFIX}vr) - left(${HELPER_PREFIX}vr))*${HELPER_PREFIX}vs)));
      if ${HELPER_PREFIX}vd = "-1" or ${HELPER_PREFIX}vd = "-1.0" then return [] fi;
      ${HELPER_PREFIX}vr end proc`,
    examples: [
      ['[seq(k, k=1..0)];', '[]'],
      ['n := 0: [seq(k^2, k=1..n)];', '[]'],
      ['L := []: [seq(L[i], i=1..nops(L))];', '[]'],
      ['r := 3..1: [seq(k, k=r)];', '[]'],
      ['[seq(1..0)];', '[]'],
      ['[seq(k, k=1..5, -1)];', '[]'],
      ['[seq(k, k=5..1, -2)];', '[5,3,1]'],
      ['[seq(k, k=2..2)];', '[2]'],
      ['[seq(k, k=-Pi..-1)];', '[-Pi,-Pi+1,-Pi+2]'],
      ['add(seq(k, k=1..0));', '0'],
      ['f := proc(n) local j; [seq(j, j=1..n)] end: f(0), f(2);', '[],[1,2]'],
      ['[seq(seq([k, j], j=1..k-1), k=1..2)];', '[[2,1]]'],
      ['seq(v^2, v in [1,2,3]);', '1,4,9'],
      ['q := seq(k*y, k=1..1): int(q, y);', '1/2*y^2'],
      ['factor(seq(y^2-k, k=1..1));', '(y+1)*(y-1)'],
      ['[seq([k, k], k=1..1)];', '[[1,1]]'],
      ['f := proc(n) local r; r := seq(i, i=1..n); [r] end: f(1), f(3);', '[1],[1,2,3]'],
    ],
  },
  {
    maple: 'op',
    // op(0, f(x)) é o nome da função; o Giac dá erro, ou 'of' para uma função sem definição
    call: (a) => (a.length === 2 && a[0].trim() === '0' ? `${HELPER_PREFIX}op(${a[1]})` : unseq(`op(${a.join(',')})`)),
    note: "op(0, sin(x)) e op(0, a+b) saem entre aspas ('sin', '+'): é como o Giac representa uma função ou operador",
    define: `${HELPER_PREFIX}op := proc(${HELPER_PREFIX}ve);
      if string(sommet(${HELPER_PREFIX}ve)) = "'of'" then return op(${HELPER_PREFIX}ve)[1] fi;
      sommet(${HELPER_PREFIX}ve) end proc`,
    examples: [
      ['op(0, f(x, y));', 'f'],
      ['op(0, a*b);', "'*'"],
      ['g := op(0, h(t)): g;', 'h'],
      ['o := op([y^2]): int(o, y);', '1/3*y^3'],
      ['factor(op([y^2-1]));', '(y+1)*(y-1)'],
      ['int(op(1..1, [y^2]), y);', '1/3*y^3'],
      ['op([[a, b]]);', '[a,b]'],
      ['[op(x+y+z)];', '[x,y,z]'],
      ['op(2, [a, b, c]);', 'b'],
    ],
  },
  {
    maple: 'add',
    // add(x) com x = lista, sequência ou um valor só
    call: (a) => (a.length === 1 ? `${ADDALL}([${a[0]}])` : accumulate('add')(a)),
    // um argumento só: desde que o seq de uma volta devolve o elemento, add(4) precisa valer 4
    define: `${ADDALL} := proc(${HELPER_PREFIX}vl) local ${HELPER_PREFIX}ve;
      if size(${HELPER_PREFIX}vl) <> 1 then return add(op(${HELPER_PREFIX}vl)) fi;
      ${HELPER_PREFIX}ve := ${HELPER_PREFIX}vl[1];
      if type(${HELPER_PREFIX}ve) = DOM_LIST then add(${HELPER_PREFIX}ve) else ${HELPER_PREFIX}ve fi end proc;
    ${PRANGE} := proc(${HELPER_PREFIX}vr) local ${HELPER_PREFIX}vq;
      if type(${HELPER_PREFIX}vr) = DOM_LIST then return ${HELPER_PREFIX}vr fi;
      ${HELPER_PREFIX}vq := ${RANGE}(${HELPER_PREFIX}vr, 1);
      if type(${HELPER_PREFIX}vq) = DOM_LIST then return 1..0 fi;
      ${HELPER_PREFIX}vr end proc`,
    examples: [
      ['add(v, v in [1,2,3]);', '6'],
      ['add(seq(i, i=1..4));', '10'],
      ['add(seq(i, i=4..4));', '4'],
      ['L := [1,2]: add(L);', '3'],
      ['add(op([]));', '0'],
      ['add(k, k=5..1);', '0'],
      ['add(k, k=1..0);', '0'],
      ['r := 3..1: add(k, k=r);', '0'],
      ['add(k, k=2..4);', '9'],
      ['add(k, k=2..2);', '2'],
      ['add(k, k=1..q);', '1/2*((q+1)^2-q-1)'],
      ['f := proc(n) local j; add(j, j=3..n) end: f(1), f(4);', '0,7'],
      ['add(add(j, j=k..1), k=1..3);', '1'],
    ],
  },
  {
    maple: 'mul',
    call: accumulate('mul'),
    examples: [
      ['mul(v, v in [2,3]);', '6'],
      ['mul(k, k=5..1);', '1'],
      ['mul(k, k=1..0);', '1'],
      ['r := 3..1: mul(k, k=r);', '1'],
      ['mul(k, k=2..4);', '24'],
      ['mul(k, k=1..q);', 'q!'],
      ['seq(mul(j, j=k..1), k=2..3);', '1,1'],
      ['mul(mul(j, j=k..1), k=2..3);', '1'],
      ['k := 7: mul(k, k=1..3), k;', '6,7'],
      ['f := proc(n) local j; mul(j, j=3..n) end: f(1), f(5);', '1,60'],
      ['g := proc(m) if m > 2 then m else 1 fi end: mul(g(m), m=1..4);', '12'],
      ['L := [2,3,4]: mul(L[j], j=1..nops(L));', '24'],
      ['mul(x - j, j=1..2);', '(x-1)*(x-2)'],
    ],
  },

  {
    maple: 'simplify',
    call: simplify,
    // o abs e o sign somem pelo texto (subs não troca o nome de uma função)
    define: `${HELPER_PREFIX}one := proc(${HELPER_PREFIX}va) 1 end proc;
    ${HELPER_PREFIX}symbolic := proc(${HELPER_PREFIX}ve) local ${HELPER_PREFIX}vr, ${HELPER_PREFIX}vs;
      ${HELPER_PREFIX}vr := simplify(${HELPER_PREFIX}ve);
      ${HELPER_PREFIX}vs := string(${HELPER_PREFIX}vr);
      if contains(${HELPER_PREFIX}vs, "abs(") = 0 and contains(${HELPER_PREFIX}vs, "sign(") = 0 then return ${HELPER_PREFIX}vr fi;
      ${HELPER_PREFIX}vs := replace(replace(${HELPER_PREFIX}vs, "abs(", "("), "sign(", "${HELPER_PREFIX}one(");
      simplify(expr(${HELPER_PREFIX}vs)) end proc`,
    examples: [
      ['simplify(sin(x)^2 + cos(x)^2, trig);', '1'],
      ['simplify((x^2-1)/(x-1), radical, size);', 'x+1'],
      ['simplify(sqrt(x^2)), simplify(sqrt(x^2), symbolic);', 'abs(x),x'],
      ['simplify(sqrt(a^2*b^4), assume=positive);', 'a*b^2'],
      ['simplify(ln(exp(x)), symbolic);', 'x'],
      ['simplify(a^4 + b^2, {a^2 = b});', '2*b^2'],
    ],
    note: 'as opções que escolhem regras (trig, radical…) são ignoradas',
  },

  // o Giac não deriva nem resolve uma soma indicada (as do student): ela é calculada antes.
  // Uma chamada como u(t) fica como está, porque o dsolve lê as equações pelo texto
  {
    maple: 'diff',
    call: (a) => (a.length >= 2 && !isApplication(a[0]) ? `diff(${[desummed(a[0]), ...a.slice(1)].join(',')})` : null),
    examples: [
      ['diff(x^3, x);', '3*x^2'],
      ['q := x^3: diff(q, x$2);', '6*x'],
      ['f := proc(x) diff(x^2, x) end;', 'proc(x) diff(x^2,x) end proc'],
    ],
  },
  {
    maple: 'fsolve',
    call: (a) => (a.length >= 1 ? `fsolve(${[desummed(a[0]), ...a.slice(1)].join(',')})` : null),
    examples: [['fsolve(x^2-2, x=0..2);', '[1.414213562]']],
  },
  {
    maple: 'solve',
    // com incógnitas num conjunto o Maple devolve conjuntos: {x = 1, y = 2}, um por solução.
    // Se as incógnitas vêm numa variável (solve(sys, vars)), o auxiliar decide na hora.
    call: (args) => {
      if (args.length === 2) return `${HELPER_PREFIX}solve(${args[0]},${args[1]})`;
      if (args.length === 1 && isSet(args[0])) return `${HELPER_PREFIX}solve(${args[0]},{op(lname(${args[0]}))})`;
      if (args.length === 1) return `${HELPER_PREFIX}solve0(${args[0]})`;
      return null;
    },
    // Locais e parâmetros com prefixo: o Giac tem escopo dinâmico e um local `r` escondia o `r`
    // da equação (solve(r + 1/r = 4, r) não resolvia).
    // Uma incógnita (calc_solve1): equação polinomial ou racional nela vai para o csolve, que dá
    // também as raízes complexas, como o Maple; o resto continua no solve (o csolve não isola
    // abs, por exemplo). Cúbica que o Giac não resolve, ou só dá rootof, sai pela fórmula de
    // Cardano na forma que o Maple 6 mostra. Raiz complexa numérica fica como a + I*b.
    // Com floats na entrada o Giac resolve sistemas grandes em racionais exatos (centenas de
    // dígitos); o Maple mantém ponto flutuante, então o resultado volta por evalf.
    define: `${HELPER_PREFIX}ctidy := proc(${HELPER_PREFIX}vz)
      if size(lname(${HELPER_PREFIX}vz)) = 0 and contains(string(${HELPER_PREFIX}vz), "I") > 0 then normal(re(${HELPER_PREFIX}vz)) + I*normal(im(${HELPER_PREFIX}vz)) else ${HELPER_PREFIX}vz fi end proc;
    ${HELPER_PREFIX}cubic := proc(${HELPER_PREFIX}va, ${HELPER_PREFIX}vb, ${HELPER_PREFIX}vc, ${HELPER_PREFIX}vd) local ${HELPER_PREFIX}vu, ${HELPER_PREFIX}vt, ${HELPER_PREFIX}vm, ${HELPER_PREFIX}vw;
      ${HELPER_PREFIX}vu := (36*${HELPER_PREFIX}vc*${HELPER_PREFIX}vb*${HELPER_PREFIX}va - 108*${HELPER_PREFIX}vd*${HELPER_PREFIX}va^2 - 8*${HELPER_PREFIX}vb^3 + 12*sqrt(3)*sqrt(4*${HELPER_PREFIX}vc^3*${HELPER_PREFIX}va - ${HELPER_PREFIX}vc^2*${HELPER_PREFIX}vb^2 - 18*${HELPER_PREFIX}vc*${HELPER_PREFIX}vb*${HELPER_PREFIX}va*${HELPER_PREFIX}vd + 27*${HELPER_PREFIX}vd^2*${HELPER_PREFIX}va^2 + 4*${HELPER_PREFIX}vd*${HELPER_PREFIX}vb^3)*${HELPER_PREFIX}va)^(1/3);
      ${HELPER_PREFIX}vt := 2/3*(3*${HELPER_PREFIX}vc*${HELPER_PREFIX}va - ${HELPER_PREFIX}vb^2)/(${HELPER_PREFIX}va*${HELPER_PREFIX}vu);
      ${HELPER_PREFIX}vm := -1/3*${HELPER_PREFIX}vb/${HELPER_PREFIX}va;
      ${HELPER_PREFIX}vw := 1/2*I*sqrt(3)*(1/6*${HELPER_PREFIX}vu/${HELPER_PREFIX}va + ${HELPER_PREFIX}vt);
      [1/6*${HELPER_PREFIX}vu/${HELPER_PREFIX}va - ${HELPER_PREFIX}vt + ${HELPER_PREFIX}vm,
       -1/12*${HELPER_PREFIX}vu/${HELPER_PREFIX}va + 1/2*${HELPER_PREFIX}vt + ${HELPER_PREFIX}vm + ${HELPER_PREFIX}vw,
       -1/12*${HELPER_PREFIX}vu/${HELPER_PREFIX}va + 1/2*${HELPER_PREFIX}vt + ${HELPER_PREFIX}vm - ${HELPER_PREFIX}vw] end proc;
    ${HELPER_PREFIX}solve1 := proc(${HELPER_PREFIX}ve, ${HELPER_PREFIX}vv) local ${HELPER_PREFIX}vp, ${HELPER_PREFIX}vn, ${HELPER_PREFIX}vk, ${HELPER_PREFIX}vq, ${HELPER_PREFIX}vt, ${HELPER_PREFIX}vr;
      if type(${HELPER_PREFIX}ve) = DOM_LIST or type(${HELPER_PREFIX}vv) = DOM_LIST then return [solve(${HELPER_PREFIX}ve, ${HELPER_PREFIX}vv)] fi;
      ${HELPER_PREFIX}vp := numer(normal(equal2diff(${HELPER_PREFIX}ve)));
      ${HELPER_PREFIX}vn := degree(${HELPER_PREFIX}vp, ${HELPER_PREFIX}vv);
      if ${HELPER_PREFIX}vn < 1 then return [solve(${HELPER_PREFIX}ve, ${HELPER_PREFIX}vv)] fi;
      ${HELPER_PREFIX}vq := 0;
      for ${HELPER_PREFIX}vk from 0 to ${HELPER_PREFIX}vn do
        ${HELPER_PREFIX}vt := coeff(${HELPER_PREFIX}vp, ${HELPER_PREFIX}vv, ${HELPER_PREFIX}vk);
        if has(${HELPER_PREFIX}vt, ${HELPER_PREFIX}vv) then return [solve(${HELPER_PREFIX}ve, ${HELPER_PREFIX}vv)] fi;
        ${HELPER_PREFIX}vq := ${HELPER_PREFIX}vq + ${HELPER_PREFIX}vt*${HELPER_PREFIX}vv^${HELPER_PREFIX}vk
      od;
      if string(normal(${HELPER_PREFIX}vp - ${HELPER_PREFIX}vq)) <> "0" then return [solve(${HELPER_PREFIX}ve, ${HELPER_PREFIX}vv)] fi;
      ${HELPER_PREFIX}vr := [csolve(${HELPER_PREFIX}ve, ${HELPER_PREFIX}vv)];
      if ${HELPER_PREFIX}vn = 3 and (size(${HELPER_PREFIX}vr) = 0 or contains(string(${HELPER_PREFIX}vr), "rootof") > 0 or string(${HELPER_PREFIX}vr) = "[[]]") then
        return ${HELPER_PREFIX}cubic(coeff(${HELPER_PREFIX}vp, ${HELPER_PREFIX}vv, 3), coeff(${HELPER_PREFIX}vp, ${HELPER_PREFIX}vv, 2), coeff(${HELPER_PREFIX}vp, ${HELPER_PREFIX}vv, 1), coeff(${HELPER_PREFIX}vp, ${HELPER_PREFIX}vv, 0)) fi;
      map(${HELPER_PREFIX}ctidy, ${HELPER_PREFIX}vr) end proc;
    ${HELPER_PREFIX}solve := proc(${HELPER_PREFIX}ve, ${HELPER_PREFIX}vv) local ${HELPER_PREFIX}vr;
      if has(eval(${HELPER_PREFIX}ve), ${INERT_SUM}) then return ${HELPER_PREFIX}solve(${DESUM}(${HELPER_PREFIX}ve, 0), ${HELPER_PREFIX}vv) fi;
      if subtype(${HELPER_PREFIX}vv) <> 2 then
        ${HELPER_PREFIX}vr := ${HELPER_PREFIX}solve1(${HELPER_PREFIX}ve, ${HELPER_PREFIX}vv);
        if size(${HELPER_PREFIX}vr) = 0 or (size(${HELPER_PREFIX}vr) = 1 and type(${HELPER_PREFIX}vr[1])==DOM_LIST and size(${HELPER_PREFIX}vr[1]) = 0) then return NULL fi;
        if string(exact(${HELPER_PREFIX}ve)) <> string(${HELPER_PREFIX}ve) then ${HELPER_PREFIX}vr := evalf(${HELPER_PREFIX}vr) fi;
        return op(${HELPER_PREFIX}vr) fi;
      ${HELPER_PREFIX}vr := [solve(${HELPER_PREFIX}ve, ${HELPER_PREFIX}vv)];
      if size(${HELPER_PREFIX}vr) = 0 or (size(${HELPER_PREFIX}vr) = 1 and type(${HELPER_PREFIX}vr[1])==DOM_LIST and size(${HELPER_PREFIX}vr[1]) = 0) then return NULL fi;
      if string(exact(${HELPER_PREFIX}ve)) <> string(${HELPER_PREFIX}ve) then ${HELPER_PREFIX}vr := evalf(${HELPER_PREFIX}vr) fi;
      ${HELPER_PREFIX}vr := map(${HELPER_PREFIX}vs -> {op(${HELPER_PREFIX}vs)}, ${HELPER_PREFIX}vr); if nops(${HELPER_PREFIX}vr) = 1 then ${HELPER_PREFIX}vr[1] else op(${HELPER_PREFIX}vr) fi end proc;
    ${HELPER_PREFIX}solve0 := proc(${HELPER_PREFIX}ve) local ${HELPER_PREFIX}vn;
      if has(eval(${HELPER_PREFIX}ve), ${INERT_SUM}) then return ${HELPER_PREFIX}solve0(${DESUM}(${HELPER_PREFIX}ve, 0)) fi;
      ${HELPER_PREFIX}vn := lname(${HELPER_PREFIX}ve);
      if size(${HELPER_PREFIX}vn) = 1 then ${HELPER_PREFIX}solve(${HELPER_PREFIX}ve, ${HELPER_PREFIX}vn[1]) else solve(${HELPER_PREFIX}ve) fi end proc`,
    examples: [
      ['solve({x+y=3, x-y=1}, {x,y});', '{x=2,y=1}'],
      ['solve({x^2=4}, {x});', '{x=2},{x=-2}'],
      ['solve({x+y=1.5, x-y=0.25}, {x,y});', '{x=0.875,y=0.625}'],
      ['solve({x=1, x=2}, {x});', ''],
      ['solve(x^2-2=0, x);', '-sqrt(2),sqrt(2)'],
      ['sol := solve({x+y=3, x-y=1}, {x,y}): rhs(sol[2]);', '1'],
      ['sys := {x+y=3, x-y=1}: vars := {x,y}: sol := solve(sys, vars): rhs(sol[1]);', '2'],
      ['solve(r + 1/r = 4, r);', '-sqrt(3)+2,sqrt(3)+2'],
      ['solve(x^2 - 5*x + 100 = 0);', '5*I/2*sqrt(15)+5/2,(-5*I)/2*sqrt(15)+5/2'],
      ['solve(x^2+1=0, x);', 'I,-I'],
      ['solve(abs(x)=1, x);', '-1,1'],
      ['solve(x^2=4.0, x);', '-2.0,2.0'],
      ['solve(sin(x)=1/2, x);', '1/6*Pi,5/6*Pi'],
      ['solve(x^2+1, x);', 'I,-I'],
      ['solve(x^3-6*x^2+11*x-6=0, x);', '1,2,3'],
      ['e := 5: solve(e*x = 1, x);', '1/5'],
    ],
  },
];
