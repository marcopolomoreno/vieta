/**
 * Compila uma expressão na forma linear do Giac (`sin(x)*exp(-x/2)`) numa função JavaScript
 * de ponto flutuante. Amostrar um gráfico assim custa microssegundos por ponto, contra uma
 * ida ao Giac por lote; é o que deixa a amostragem adaptativa, as grades do plot3d e os
 * quadros de animação baratos. Se a expressão tiver algo que não sabemos calcular (função do
 * usuário, `int` não avaliada…), `compile` devolve `null` e quem chama pede os valores ao Giac.
 */
import { type Node, ParseError, parseGiac } from '../render/giac-parse';

export type NumFn = (...args: number[]) => number;

const F1: Record<string, (x: number) => number> = {
  sin: Math.sin, cos: Math.cos, tan: Math.tan,
  sec: (x) => 1 / Math.cos(x), csc: (x) => 1 / Math.sin(x), cot: (x) => 1 / Math.tan(x),
  arcsin: Math.asin, arccos: Math.acos, arctan: Math.atan,
  asin: Math.asin, acos: Math.acos, atan: Math.atan,
  arcsec: (x) => Math.acos(1 / x), arccsc: (x) => Math.asin(1 / x), arccot: (x) => Math.PI / 2 - Math.atan(x),
  sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh,
  sech: (x) => 1 / Math.cosh(x), csch: (x) => 1 / Math.sinh(x), coth: (x) => 1 / Math.tanh(x),
  arcsinh: Math.asinh, arccosh: Math.acosh, arctanh: Math.atanh,
  asinh: Math.asinh, acosh: Math.acosh, atanh: Math.atanh,
  exp: Math.exp, ln: Math.log, log: Math.log, log10: Math.log10, log2: Math.log2,
  sqrt: Math.sqrt, abs: Math.abs, sign: Math.sign, signum: Math.sign,
  floor: Math.floor, ceil: Math.ceil, round: Math.round, trunc: Math.trunc, frac: (x) => x - Math.trunc(x),
  Heaviside: (x) => (x < 0 ? 0 : x > 0 ? 1 : NaN),
  Dirac: (x) => (x === 0 ? Infinity : 0),
  erf, erfc: (x) => 1 - erf(x),
  Gamma: gamma, GAMMA: gamma, lnGamma: (x) => Math.log(Math.abs(gamma(x))),
  re: (x) => x, im: () => 0, conj: (x) => x, evalf: (x) => x,
  Si: (x) => simpson((t) => (t === 0 ? 1 : Math.sin(t) / t), 0, x),
  Ci: (x) => 0.5772156649015329 + Math.log(x) + simpson((t) => (t === 0 ? 0 : (Math.cos(t) - 1) / t), 0, x),
};

const CONSTANTS: Record<string, number> = { pi: Math.PI, Pi: Math.PI, Catalan: 0.915965594177219, euler_gamma: 0.5772156649015329, infinity: Infinity, inf: Infinity };

type Code = (env: Float64Array) => number;

/** Compila `src` como função das variáveis `vars` (na ordem). `null` se não der. */
export function compile(src: string, vars: readonly string[]): NumFn | null {
  let node: Node;
  try {
    node = parseGiac(src);
  } catch (e) {
    if (e instanceof ParseError) return null;
    throw e;
  }
  return compileNode(node, vars);
}

export function compileNode(node: Node, vars: readonly string[]): NumFn | null {
  try {
    const code = build(node, vars);
    const env = new Float64Array(vars.length);
    return (...args: number[]) => {
      for (let i = 0; i < args.length; i++) env[i] = args[i];
      const v = code(env);
      return typeof v === 'number' ? v : NaN;
    };
  } catch (e) {
    if (e instanceof Unsupported) return null;
    throw e;
  }
}

class Unsupported extends Error {}

function build(n: Node, vars: readonly string[]): Code {
  switch (n.t) {
    case 'num': {
      const v = Number(n.v);
      return () => v;
    }
    case 'name': {
      const i = vars.indexOf(n.v);
      if (i >= 0) return (env) => env[i];
      if (n.v in CONSTANTS) {
        const v = CONSTANTS[n.v];
        return () => v;
      }
      if (n.v === 'undef') return () => NaN;
      throw new Unsupported(n.v);
    }
    case 'neg': {
      const e = build(n.e, vars);
      return (env) => -e(env);
    }
    case 'fact': {
      const e = build(n.e, vars);
      return (env) => gamma(e(env) + 1);
    }
    case 'bin': return binary(n.op, build(n.l, vars), build(n.r, vars));
    case 'call': return call(n, vars);
    default: throw new Unsupported(n.t);
  }
}

function binary(op: string, l: Code, r: Code): Code {
  switch (op) {
    case '+': return (env) => l(env) + r(env);
    case '-': return (env) => l(env) - r(env);
    case '*': return (env) => l(env) * r(env);
    case '/': return (env) => l(env) / r(env);
    case '^': return (env) => power(l(env), r(env));
    case '<': return (env) => (l(env) < r(env) ? 1 : 0);
    case '<=': return (env) => (l(env) <= r(env) ? 1 : 0);
    case '>': return (env) => (l(env) > r(env) ? 1 : 0);
    case '>=': return (env) => (l(env) >= r(env) ? 1 : 0);
    case '=': return (env) => (l(env) === r(env) ? 1 : 0);
    case '<>': return (env) => (l(env) !== r(env) ? 1 : 0);
    case 'and': return (env) => (l(env) && r(env) ? 1 : 0);
    case 'or': return (env) => (l(env) || r(env) ? 1 : 0);
    case 'mod': return (env) => { const a = l(env), b = r(env); return a - b * Math.floor(a / b); };
    default: throw new Unsupported(op);
  }
}

/** Potência real: raiz ímpar de negativo é real (como `surd`); expoente fracionário par → NaN. */
function power(a: number, b: number): number {
  if (a >= 0 || Number.isInteger(b)) return a ** b;
  return NaN;
}

function call(n: Extract<Node, { t: 'call' }>, vars: readonly string[]): Code {
  if (n.f.t !== 'name') throw new Unsupported('call');
  const f = n.f.v;
  const args = n.args.map((a) => build(a, vars));
  if (args.length === 1 && f in F1) {
    const g = F1[f];
    const a = args[0];
    return (env) => g(a(env));
  }
  switch (f) {
    case 'arctan':
    case 'atan2':
      if (args.length === 2) return (env) => Math.atan2(args[0](env), args[1](env));
      break;
    case 'max': return (env) => Math.max(...args.map((a) => a(env)));
    case 'min': return (env) => Math.min(...args.map((a) => a(env)));
    case 'surd':
      if (args.length === 2) return (env) => { const x = args[0](env), k = args[1](env); return x < 0 && k % 2 === 1 ? -((-x) ** (1 / k)) : x ** (1 / k); };
      break;
    case 'root':
      if (args.length === 2) return (env) => args[0](env) ** (1 / args[1](env));
      break;
    case 'log':
      if (args.length === 2) return (env) => Math.log(args[1](env)) / Math.log(args[0](env));
      break;
    case 'piecewise':
    case 'when':
    case 'ifte':
      return piecewise(args);
  }
  throw new Unsupported(f);
}

/** piecewise(c1, v1, c2, v2, ..., [senão]) */
function piecewise(args: Code[]): Code {
  return (env) => {
    let i = 0;
    for (; i + 1 < args.length; i += 2) if (args[i](env)) return args[i + 1](env);
    return i < args.length ? args[i](env) : 0;
  };
}

/** Função erro (Abramowitz–Stegun 7.1.26 refinada; erro < 1.2e-7). */
function erf(x: number): number {
  const t = 1 / (1 + 0.5 * Math.abs(x));
  const y = 1 - t * Math.exp(-x * x - 1.26551223 + t * (1.00002368 + t * (0.37409196 + t * (0.09678418 + t * (-0.18628806 + t * (0.27886807 + t * (-1.13520398 + t * (1.48851587 + t * (-0.82215223 + t * 0.17087277)))))))));
  return x >= 0 ? y : -y;
}

/** Gama por Lanczos (g = 7), com reflexão para x < 0.5. */
function gamma(x: number): number {
  if (x < 0.5) return Math.PI / (Math.sin(Math.PI * x) * gamma(1 - x));
  const c = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
  x -= 1;
  let a = c[0];
  const t = x + 7.5;
  for (let i = 1; i < 9; i++) a += c[i] / (x + i);
  return Math.sqrt(2 * Math.PI) * t ** (x + 0.5) * Math.exp(-t) * a;
}

function simpson(f: (t: number) => number, a: number, b: number): number {
  const n = 64;
  const h = (b - a) / n;
  let s = f(a) + f(b);
  for (let i = 1; i < n; i++) s += (i % 2 ? 4 : 2) * f(a + i * h);
  return (s * h) / 3;
}
