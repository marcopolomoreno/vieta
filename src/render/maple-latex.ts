/**
 * Impressor 2D: AST da saída do Giac → LaTeX (KaTeX) nas convenções do Maple 6.
 *
 * Exemplos: atan → arctan, exp(x) → e^x, x^(1/2) → √x, Pi → π, I fica I,
 * 0.333 → .333, x^5*order_size(x) → O(x^5), a[1] → a₁, multiplicação por justaposição.
 */
import { type Node, PREC_NEG, PREC_NOT, binaryPrec, parseGiac } from './giac-parse';

/** Nomes do Giac que o Maple escreve de outro jeito. */
const RENAME: Record<string, string> = {
  asin: 'arcsin', acos: 'arccos', atan: 'arctan', acot: 'arccot', asec: 'arcsec', acsc: 'arccsc',
  asinh: 'arcsinh', acosh: 'arccosh', atanh: 'arctanh', acoth: 'arccoth',
  function_diff: 'D', integrate: 'int', Gamma: 'GAMMA',
};

/** Funções escritas em fonte romana. */
const UPRIGHT = new Set([
  'sin', 'cos', 'tan', 'cot', 'sec', 'csc', 'sinh', 'cosh', 'tanh', 'coth', 'sech', 'csch',
  'arcsin', 'arccos', 'arctan', 'arccot', 'arcsec', 'arccsc', 'arcsinh', 'arccosh', 'arctanh', 'arccoth',
  'ln', 'log', 'log10', 'exp', 'erf', 'erfc', 'signum', 'max', 'min', 'floor', 'ceil', 'round', 'trunc',
  'frac', 'gcd', 'lcm', 'mod', 'irem', 'iquo', 'binomial', 'csgn', 'Re', 'Im', 'conjugate', 'argument',
  'Psi', 'GAMMA', 'Zeta', 'dilog', 'Ei', 'Si', 'Ci', 'LambertW', 'Heaviside', 'Dirac', 'BesselJ', 'BesselY',
  'det', 'rank', 'trace', 'transpose', 'inverse', 'RootOf', 'table', 'O', 'D',
]);

const GREEK = new Set([
  'alpha', 'beta', 'gamma', 'delta', 'epsilon', 'zeta', 'eta', 'theta', 'iota', 'kappa', 'lambda', 'mu',
  'nu', 'xi', 'pi', 'rho', 'sigma', 'tau', 'upsilon', 'phi', 'chi', 'psi', 'omega',
  'Gamma', 'Delta', 'Theta', 'Lambda', 'Xi', 'Pi', 'Sigma', 'Upsilon', 'Phi', 'Psi', 'Omega',
]);

const SPECIAL_NAMES: Record<string, string> = {
  Pi: '\\pi', infinity: '\\infty', I: 'I', gamma: '\\gamma', true: '\\mathit{true}', false: '\\mathit{false}',
  FAIL: '\\mathit{FAIL}', undefined: '\\mathit{undefined}', undef: '\\mathit{undefined}', euler_gamma: '\\gamma',
};

const RELATIONS: Record<string, string> = { '=': '=', '<>': '\\neq ', '<': '<', '<=': '\\leq ', '>': '>', '>=': '\\geq ' };
const WORD_BINOPS: Record<string, string> = {
  and: '\\mathbf{and}', or: '\\mathbf{or}', xor: '\\mathbf{xor}', implies: '\\mathbf{implies}',
  mod: '\\bmod', union: '\\cup', intersect: '\\cap', minus: '\\setminus', '@': '@', '@@': '@@', '&*': '\\mathbin{\\&*}',
  '$': '\\$', ':=': '\\mathrel{:=}', '->': '\\rightarrow',
};

interface Ctx {
  /** Dentro de expoente: frações viram a/b em linha, como no Maple. */
  exponent: boolean;
}

const ROOT: Ctx = { exponent: false };

/**
 * Posição de um nome na sessão (ordem em que apareceu nas entradas), ou `undefined` se o nome
 * nunca foi digitado.
 */
export type NameRank = (name: string) => number | undefined;

/** Converte a saída em texto do Giac em LaTeX. Lança ParseError se não reconhecer. */
export function giacToLatex(text: string, rank?: NameRank): string {
  const tree = parseGiac(text);
  return emitTop(complexOrder(rank ? firstAppearanceOrder(tree, rank) : tree));
}

/**
 * Fatores de um produto na ordem em que os nomes apareceram na sessão. O Maple guarda os
 * produtos pela posição interna dos nomes, que na prática é a ordem de digitação (m*g*h1 fica
 * `m g h1`); o Giac ordena à sua maneira (`g*h1*m`). Só se movem os fatores que são um nome (ou
 * índice, ou potência de um deles) já visto: eles trocam de lugar entre as casas que ocupavam, e
 * o resto do produto (coeficiente, funções, somas) fica onde o Giac pôs.
 */
function firstAppearanceOrder(n: Node, rank: NameRank): Node {
  const rec = (m: Node) => firstAppearanceOrder(m, rank);
  switch (n.t) {
    case 'num': case 'name': case 'str': return n;
    case 'call': return { ...n, f: rec(n.f), args: n.args.map(rec) };
    case 'index': return { ...n, base: rec(n.base), args: n.args.map(rec) };
    case 'list': case 'set': case 'seq': return { ...n, items: n.items.map(rec) };
    case 'neg': case 'not': case 'fact': return { ...n, e: rec(n.e) };
    case 'bin': {
      if (n.op !== '*') return { ...n, l: rec(n.l), r: rec(n.r) };
      const factors: Node[] = [];
      const walk = (m: Node) => {
        if (m.t === 'bin' && m.op === '*') { walk(m.l); walk(m.r); } else factors.push(rec(m));
      };
      walk(n);
      const slots = factors.flatMap((f, i) => (symbolRank(f, rank) === undefined ? [] : [i]));
      const sorted = slots.map((i) => factors[i]).sort((a, b) => symbolRank(a, rank)! - symbolRank(b, rank)!);
      slots.forEach((i, k) => { factors[i] = sorted[k]; });
      return factors.slice(1).reduce<Node>((acc, f) => ({ t: 'bin', op: '*', l: acc, r: f }), factors[0]);
    }
  }
}

/** Posição do nome de um fator (`m`, `y[a]`, `v^2`); `undefined` para qualquer outro fator. */
function symbolRank(f: Node, rank: NameRank): number | undefined {
  const base = f.t === 'bin' && f.op === '^' ? f.l : f;
  const name = base.t === 'index' ? base.base : base;
  return name.t === 'name' ? rank(name.v) : undefined;
}

/**
 * Nível de fora: sequência, lista e conjunto podem quebrar a linha depois das vírgulas
 * (with(plots), solve com várias raízes). O KaTeX não quebra dentro de \left[ … \right]; por
 * isso uma lista longa usa colchetes simples.
 */
function emitTop(n: Node): string {
  const items = (xs: Node[]) => xs.map((x) => emit(x, ROOT)).join(',\\allowbreak\\,');
  if (n.t === 'seq') return items(n.items);
  if (n.t === 'list' || n.t === 'set') {
    const body = items(n.items);
    if (body.length < LONG_LIST) return emit(n, ROOT);
    return n.t === 'list' ? `\\lbrack ${body}\\rbrack` : `\\{${body}\\}`;
  }
  return emit(n, ROOT);
}

/** Tamanho (em caracteres de LaTeX) a partir do qual uma lista do nível de fora pode quebrar. */
const LONG_LIST = 160;

// ---- números complexos na ordem do Maple ----
// O Giac escreve 5*I/2*sqrt(15)+5/2; o Maple, 5/2+5/2*I*sqrt(15): parte real antes, e o
// coeficiente numérico antes do I. Só mexe em expressões que contêm I.

const hasI = (n: Node): boolean => {
  switch (n.t) {
    case 'name': return n.v === 'I';
    case 'num': case 'str': return false;
    case 'call': return hasI(n.f) || n.args.some(hasI);
    case 'index': return hasI(n.base) || n.args.some(hasI);
    case 'list': case 'set': case 'seq': return n.items.some(hasI);
    case 'bin': return hasI(n.l) || hasI(n.r);
    case 'neg': case 'not': case 'fact': return hasI(n.e);
  }
};

/** Tem algum nome além de I? (nomes de função não contam; Pi conta: o Maple mostra 2π + 1) */
const hasVar = (n: Node): boolean => {
  switch (n.t) {
    case 'name': return n.v !== 'I';
    case 'num': case 'str': return false;
    case 'call': return n.args.some(hasVar);
    case 'index': return true;
    case 'list': case 'set': case 'seq': return n.items.some(hasVar);
    case 'bin': return hasVar(n.l) || hasVar(n.r);
    case 'neg': case 'not': case 'fact': return hasVar(n.e);
  }
};

/** Soma só de constantes (raízes: -sqrt(3)+2): o número vai primeiro, como no Maple (2 - √3). */
const isNumberTerm = (n: Node) => n.t === 'num' || (n.t === 'bin' && n.op === '/' && n.l.t === 'num' && n.r.t === 'num');

function complexOrder(n: Node): Node {
  if (!hasI(n)) {
    // sem I, só mexe em soma de números e radicais (raízes de solve)
    if (n.t === 'seq' || n.t === 'list' || n.t === 'set') return { ...n, items: n.items.map(complexOrder) };
    if (n.t === 'bin' && (n.op === '+' || n.op === '-') && !hasVar(n)) return reorderSum(n);
    return n;
  }
  switch (n.t) {
    case 'call': return { ...n, args: n.args.map(complexOrder) };
    case 'index': return { ...n, args: n.args.map(complexOrder) };
    case 'list': case 'set': case 'seq': return { ...n, items: n.items.map(complexOrder) };
    case 'neg': return { ...n, e: complexOrder(n.e) };
    case 'bin':
      if (n.op === '+' || n.op === '-') return reorderSum(n);
      if (n.op === '*' || n.op === '/') return reorderProduct(n);
      return { ...n, l: complexOrder(n.l), r: complexOrder(n.r) };
    default: return n;
  }
}

/** Termos de uma soma com sinal; os que não têm I vêm primeiro (ordem estável). */
function reorderSum(n: Node): Node {
  const terms: { neg: boolean; e: Node }[] = [];
  const walk = (m: Node, neg: boolean) => {
    if (m.t === 'bin' && (m.op === '+' || m.op === '-')) {
      walk(m.l, neg);
      walk(m.r, m.op === '-' ? !neg : neg);
    } else if (m.t === 'neg') walk(m.e, !neg);
    else {
      const [minus, e] = stripNeg(complexOrder(m));
      terms.push({ neg: minus !== neg, e });
    }
  };
  walk(n, false);
  const constant = !hasVar(n);
  const rank = (t: { e: Node }) => (hasI(t.e) ? 2 : constant && isNumberTerm(t.e) ? 0 : 1);
  const sorted = [0, 1, 2].flatMap((r) => terms.filter((t) => rank(t) === r));
  return sorted.slice(1).reduce<Node>(
    (acc, t) => ({ t: 'bin', op: t.neg ? '-' : '+', l: acc, r: t.e }),
    sorted[0].neg ? negLeft(sorted[0].e) : sorted[0].e,
  );
}

/** Sinal de menos no fator mais à esquerda (como o parser deixa -1/2*x): [tinha, sem ele]. */
function stripNeg(e: Node): [boolean, Node] {
  if (e.t === 'neg') return [true, e.e];
  if (e.t === 'bin' && (e.op === '*' || e.op === '/')) {
    const [m, l] = stripNeg(e.l);
    return [m, m ? { ...e, l } : e];
  }
  return [false, e];
}

function negLeft(e: Node): Node {
  if (e.t === 'bin' && (e.op === '*' || e.op === '/')) return { ...e, l: negLeft(e.l) };
  return { t: 'neg', e };
}

/** c*I/d*X → c/d*I*X: coeficiente numérico primeiro, depois I, depois o resto. */
function reorderProduct(n: Extract<Node, { t: 'bin' }>): Node {
  const num: Node[] = [];
  const den: Node[] = [];
  let neg = false;
  const walk = (m: Node, inDen: boolean) => {
    if (m.t === 'bin' && m.op === '*') {
      walk(m.l, inDen);
      walk(m.r, inDen);
    } else if (m.t === 'bin' && m.op === '/') {
      walk(m.l, inDen);
      walk(m.r, !inDen);
    } else if (m.t === 'neg' && !inDen) {
      neg = !neg;
      walk(m.e, inDen);
    } else (inDen ? den : num).push(m);
  };
  walk(n, false);
  const isI = (m: Node) => m.t === 'name' && m.v === 'I';
  if (!num.some(isI) || den.some((d) => d.t !== 'num')) {
    return { ...n, l: complexOrder(n.l), r: complexOrder(n.r) };
  }
  const coef: Node[] = num.filter((m) => m.t === 'num');
  const rest = num.filter((m) => m.t !== 'num' && !isI(m)).map(complexOrder);
  const mul = (a: Node, b: Node): Node => ({ t: 'bin', op: '*', l: a, r: b });
  let c: Node | null = coef.length ? coef.reduce(mul) : null;
  if (den.length) c = { t: 'bin', op: '/', l: c ?? { t: 'num', v: '1' }, r: den.reduce(mul) };
  const nI = num.filter(isI).length;
  let out: Node = c ? mul(c, { t: 'name', v: 'I' }) : { t: 'name', v: 'I' };
  for (let k = 1; k < nI; k++) out = mul(out, { t: 'name', v: 'I' });
  for (const r of rest) out = mul(out, r);
  return neg ? negLeft(out) : out;
}

const escapeText = (s: string) =>
  s.replace(/[\\{}$&#^_%~]/g, (c) => (c === '\\' ? '\\textbackslash{}' : c === '~' ? '\\textasciitilde{}' : c === '^' ? '\\textasciicircum{}' : '\\' + c));

function nameLatex(raw: string): string {
  if (raw in SPECIAL_NAMES) return SPECIAL_NAMES[raw];
  const v = RENAME[raw] ?? raw;
  if (GREEK.has(v)) return '\\' + v;
  if (v.length === 1) return v;
  return `\\mathit{${escapeText(v)}}`;
}

/** Funções que o Maple mostra com símbolo próprio. */
const FUNC_SYMBOL: Record<string, string> = { GAMMA: '\\Gamma', Psi: '\\Psi', Zeta: '\\zeta' };

function funcName(f: Node): string {
  if (f.t !== 'name') return emit(f, ROOT);
  const v = RENAME[f.v] ?? f.v;
  if (v in FUNC_SYMBOL) return FUNC_SYMBOL[v];
  if (UPRIGHT.has(v)) return `\\mathrm{${escapeText(v)}}`;
  return nameLatex(f.v);
}

/** Números: longos podem quebrar linha; floats no estilo do Maple 6 (.333, .15 10^(-9)). */
function numLatex(v: string): string {
  return breakable(numText(v));
}

/**
 * Número com mais de 30 caracteres ganha um ponto de quebra a cada 10 (`evalf(Pi, 200)`,
 * `100!`): a linha quebra na largura da janela em vez de criar barra de rolagem.
 */
function breakable(s: string): string {
  if (s.length <= 30 || !/^[0-9.]+$/.test(s)) return s;
  return s.replace(/.{10}(?=.)/g, '$&\\allowbreak ');
}

function numText(v: string): string {
  if (/^[0-9]+$/.test(v)) return v;
  const m = /^([0-9]*)\.?([0-9]*)(?:[eE]([+-]?[0-9]+))?$/.exec(v);
  if (!m) return v;
  const [, intPart, fracPart, exp] = m;
  if (exp === undefined) {
    const ip = intPart.replace(/^0+(?=.)/, '');
    if (ip === '0' || ip === '') return `.${fracPart || '0'}`;
    return /^0*$/.test(fracPart) ? `${ip}.` : `${ip}.${fracPart}`; // 2.0 → 2. (Maple 6)
  }
  // normaliza para .ddd 10^e, como o Maple: valor = 0.<digits> × 10^(pointPos + exp)
  const all = intPart + fracPart;
  const zeros = all.match(/^0*/)![0].length;
  const digits = all.slice(zeros).replace(/0+$/, '');
  if (digits === '') return '0.';
  const e = intPart.length - zeros + parseInt(exp, 10);
  return `.${digits}\\,10^{${e}}`;
}

const isNumber = (n: Node) => n.t === 'num';
const isRational = (n: Node, a: string, b: string) =>
  n.t === 'bin' && n.op === '/' && n.l.t === 'num' && n.l.v === a && n.r.t === 'num' && n.r.v === b;

function prec(n: Node): number {
  switch (n.t) {
    case 'bin': return binaryPrec(n.op);
    case 'neg': return PREC_NEG;
    case 'not': return PREC_NOT;
    case 'seq': return 0;
    case 'fact': return 14;
    default: return 20;
  }
}

const paren = (s: string) => `\\left(${s}\\right)`;

function wrap(n: Node, min: number, ctx: Ctx): string {
  const s = emit(n, ctx);
  return prec(n) < min ? paren(s) : s;
}

const list = (items: Node[], ctx: Ctx) => items.map((x) => emit(x, ctx)).join(',\\,');

/** Achata a*b*c em [a, b, c]. */
function factors(n: Node): Node[] {
  return n.t === 'bin' && n.op === '*' ? [...factors(n.l), ...factors(n.r)] : [n];
}

function emitProduct(n: Node, ctx: Ctx): string {
  const fs = factors(n);
  // termo de ordem de série: x^5*order_size(x) → O(x^5)
  const oi = fs.findIndex((f) => f.t === 'call' && f.f.t === 'name' && f.f.v === 'order_size');
  if (oi >= 0) {
    const rest = fs.filter((_, i) => i !== oi);
    const inner = rest.length === 0 ? '1' : rest.map((f) => wrap(f, 10, ctx)).join('\\,');
    return `\\mathrm{O}${paren(inner)}`;
  }
  let out = '';
  fs.forEach((f, i) => {
    if (i === 0) out += wrap(f, 10, ctx);
    else out += (isNumber(f) ? '\\times ' : '\\,') + wrap(f, f.t === 'neg' ? 12 : 11, ctx);
  });
  return out;
}

function emitPower(base: Node, exp: Node, ctx: Ctx): string {
  if (isRational(exp, '1', '2')) return `\\sqrt{${emit(base, ctx)}}`;
  if (exp.t === 'neg' && isRational(exp.e, '1', '2')) return `\\frac{1}{\\sqrt{${emit(base, ctx)}}}`;
  if (base.t === 'name' && base.v === 'e') return `e^{${emit(exp, { exponent: true })}}`;
  const needsParen = base.t === 'bin' || base.t === 'neg' || base.t === 'fact' || base.t === 'not' ||
    (base.t === 'num' && (base.v.includes('.') || base.v.includes('e')));
  const b = needsParen ? paren(emit(base, ctx)) : emit(base, ctx);
  return `{${b}}^{${emit(exp, { exponent: true })}}`;
}

/** Extrai (var, a, b) de `k=a..b`; `null` se não for esse formato. */
function rangeEq(n: Node): [Node, Node, Node] | null {
  if (n.t === 'bin' && n.op === '=' && n.r.t === 'bin' && n.r.op === '..') return [n.l, n.r.l, n.r.r];
  return null;
}

/** Separa as linhas de uma matriz; com frações dentro, elas precisam de folga para não encostar. */
function joinRows(rows: string[]): string {
  return rows.join(rows.some((r) => r.includes('\\frac')) ? ' \\\\[0.5em] ' : ' \\\\ ');
}

function emitMatrix(rows: Node[], ctx: Ctx): string | null {
  if (rows.length === 0 || !rows.every((r) => r.t === 'list')) return null;
  const cols = (rows[0] as { items: Node[] }).items.length;
  if (cols === 0 || !rows.every((r) => (r as { items: Node[] }).items.length === cols)) return null;
  const body = joinRows(rows.map((r) => (r as { items: Node[] }).items.map((x) => emit(x, ctx)).join(' & ')));
  return `\\left[\\begin{array}{${'c'.repeat(cols)}}${body}\\end{array}\\right]`;
}

function emitCall(n: Extract<Node, { t: 'call' }>, ctx: Ctx): string {
  const f = n.f.t === 'name' ? n.f.v : null;
  const a = n.args;
  switch (f) {
    case 'exp':
      if (a.length === 1) return a[0].t === 'num' && a[0].v === '1' ? 'e' : `e^{${emit(a[0], { exponent: true })}}`;
      break;
    case 'sqrt':
      if (a.length === 1) return `\\sqrt{${emit(a[0], ctx)}}`;
      break;
    case 'abs':
      if (a.length === 1) return `\\left|${emit(a[0], ctx)}\\right|`;
      break;
    case 'factorial':
      if (a.length === 1) return `${wrap(a[0], 15, ctx)}!`;
      break;
    case 'order_size':
      return `\\mathrm{O}${paren(list(a, ctx))}`;
    case 'integrate':
    case 'int':
    case 'Int':
      if (a.length === 2) {
        const r = rangeEq(a[1]);
        const body = wrap(a[0], 8, ctx);
        if (r) return `\\int_{${emit(r[1], ctx)}}^{${emit(r[2], ctx)}}${body}\\,d${emit(r[0], ctx)}`;
        return `\\int ${body}\\,d${wrap(a[1], 20, ctx)}`;
      }
      break;
    case 'sum':
    case 'Sum':
    case 'product':
    case 'Product':
      if (a.length === 2) {
        const sym = f.toLowerCase() === 'sum' ? '\\sum' : '\\prod';
        const r = rangeEq(a[1]);
        const body = wrap(a[0], 9, ctx);
        if (r) return `${sym}_{${emit(r[0], ctx)}=${emit(r[1], ctx)}}^{${emit(r[2], ctx)}}${body}`;
        return `${sym}_{${emit(a[1], ctx)}}${body}`;
      }
      break;
    case 'limit':
    case 'Limit':
      if (a.length >= 2 && a[1].t === 'bin' && a[1].op === '=') {
        return `\\lim_{${emit(a[1].l, ctx)}\\to ${emit(a[1].r, ctx)}}${wrap(a[0], 9, ctx)}`;
      }
      break;
    case 'diff':
    case 'Diff':
      if (a.length === 2 || (a.length === 3 && a[2].t === 'num')) {
        const order = a.length === 3 ? (a[2] as { v: string }).v : '1';
        const v = emit(a[1], ctx);
        const d = order === '1' ? `\\frac{\\partial}{\\partial ${v}}` : `\\frac{\\partial^{${order}}}{\\partial ${v}^{${order}}}`;
        return `${d}${wrap(a[0], 9, ctx)}`;
      }
      break;
    case 'Matrix':
    case 'matrix':
      if (a.length === 1 && a[0].t === 'list') {
        const m = emitMatrix(a[0].items, ctx);
        if (m) return m;
      }
      break;
    case 'piecewise':
      if (a.length >= 2) {
        const rows: string[] = [];
        for (let i = 0; i + 1 < a.length; i += 2) rows.push(`${emit(a[i + 1], ctx)} & ${emit(a[i], ctx)}`);
        if (a.length % 2 === 1) rows.push(`${emit(a[a.length - 1], ctx)} & \\mathit{otherwise}`);
        return `\\begin{cases}${joinRows(rows)}\\end{cases}`;
      }
      break;
  }
  const head = n.f.t === 'name' ? funcName(n.f) : wrap(n.f, 15, ctx);
  return `${head}${paren(list(a, ctx))}`;
}

function emit(n: Node, ctx: Ctx): string {
  switch (n.t) {
    case 'num': return numLatex(n.v);
    case 'name': return nameLatex(n.v);
    case 'str': return `\\text{"${escapeText(n.v)}"}`;
    case 'seq': return list(n.items, ctx);
    case 'list': return `\\left[${list(n.items, ctx)}\\right]`;
    case 'set': return `\\left\\{${list(n.items, ctx)}\\right\\}`;
    case 'neg': return `-${wrap(n.e, PREC_NEG + 1, ctx)}`;
    case 'not': return `\\mathbf{not}\\ ${wrap(n.e, PREC_NOT, ctx)}`;
    case 'fact': return `${wrap(n.e, 15, ctx)}!`;
    case 'index': {
      if (n.base.t === 'name' && n.base.v === 'matrix') {
        const m = emitMatrix(n.args, ctx);
        if (m) return m;
      }
      return `{${wrap(n.base, 15, ctx)}}_{${list(n.args, ctx)}}`;
    }
    case 'call': return emitCall(n, ctx);
    case 'bin': return emitBin(n, ctx);
  }
}

function emitBin(n: Extract<Node, { t: 'bin' }>, ctx: Ctx): string {
  const p = binaryPrec(n.op);
  switch (n.op) {
    case '+': return `${wrap(n.l, p, ctx)}+${wrap(n.r, p + 1, ctx)}`;
    case '-': return `${wrap(n.l, p, ctx)}-${wrap(n.r, p + 1, ctx)}`;
    case '*': return emitProduct(n, ctx);
    case '/':
      if (ctx.exponent) return `${wrap(n.l, p, ctx)}/${wrap(n.r, p + 1, ctx)}`;
      return `\\frac{${emit(n.l, ctx)}}{${emit(n.r, ctx)}}`;
    case '^': return emitPower(n.l, n.r, ctx);
    case '->': {
      const params = n.l.t === 'seq' ? list(n.l.items, ctx) : emit(n.l, ctx);
      return `${params}\\rightarrow ${emit(n.r, ctx)}`;
    }
  }
  if (n.op === '..') return `${wrap(n.l, p + 1, ctx)}\\,..\\,${wrap(n.r, p + 1, ctx)}`;
  if (n.op in RELATIONS) return `${wrap(n.l, p + 1, ctx)}${RELATIONS[n.op]}${wrap(n.r, p + 1, ctx)}`;
  const sym = WORD_BINOPS[n.op] ?? n.op;
  return `${wrap(n.l, p, ctx)} ${sym} ${wrap(n.r, p + 1, ctx)}`;
}
