/**
 * Monta um gráfico (`PlotData`) a partir de um comando já avaliado pelo Giac. Roda no worker
 * (e em Node): recebe os argumentos em forma linear, separa opções, compila as expressões
 * (`compile.ts`) e amostra. O que o compilador não entende é calculado pelo Giac em lote.
 */
import { HELPER_PREFIX } from '../compat/shims/types';
import { tokenize } from '../compat/tokens';
import { type Node, parseGiac } from '../render/giac-parse';
import { type NumFn, compile, compileNode } from './compile';
import { type Vec3, isosurface, joinSegments, surfaceContour, tubeSurface } from './geometry';
import { numText, printNode, substitute } from './print';
import { SHADINGS } from './shading';
import type { Axes, Curve, CurveSource, Lighting, LineStyle, Plot2D, Plot3D, PlotData, PlotFrame, Range, Shading, Style3D, Surface, Symbol, Text2D } from './types';

const P = HELPER_PREFIX;

export interface PlotHost {
  /** `caseval` cru do Giac (sem pré-processador). */
  giac(cmd: string): string;
  /** Gráfico já montado com o marcador `calc_PLOT(n)`. */
  stored(id: number): PlotData | undefined;
}

/** Erro mostrado ao usuário como `Error, (in plot) ...`. */
export class PlotError extends Error {}

export interface Arg {
  text: string;
  isString: boolean;
  node: Node | null;
}

export function toArgs(raw: readonly { text: string; isString: boolean }[]): Arg[] {
  return raw.map((a) => {
    if (a.isString) return { ...a, node: { t: 'str', v: a.text } };
    try {
      // o Giac imprime nomes protegidos entre aspas simples: 'color'=red
      return { ...a, node: parseGiac(a.text.replace(/'([A-Za-z_]\w*)'/g, '$1')) };
    } catch {
      return { ...a, node: null }; // procedimento (proc ... end) e afins
    }
  });
}

// ---------------------------------------------------------------- opções

const OPTION_NAMES = new Set([
  'color', 'colour', 'thickness', 'linestyle', 'style', 'symbol', 'symbolsize', 'numpoints', 'view',
  'labels', 'title', 'axes', 'scaling', 'discont', 'gridlines', 'legend', 'filled', 'coords', 'grid',
  'frames', 'insequence', 'orientation', 'contours', 'arrows', 'tickmarks', 'xtickmarks', 'ytickmarks',
  'font', 'titlefont', 'axesfont', 'labelfont', 'labeldirections', 'shading', 'lightmodel', 'light',
  'ambientlight', 'projection', 'resolution', 'adaptive', 'sample', 'align', 'transparency', 'caption',
  'size', 'method', 'stepsize', 'maxfun', 'refine', 'background', 'axis', 'colorscheme', 'glossiness',
  'linecolor', 'dirgrid', 'arrowsize', 'smartview', 'useunits', 'legendstyle', 'scene', 'animatecurves',
  'radius', 'tubepoints',
]);

class Options {
  private readonly map = new Map<string, Node>();
  constructor(nodes: Node[]) {
    for (const n of nodes) {
      if (n.t === 'bin' && n.op === '=' && n.l.t === 'name') {
        const k = n.l.v === 'colour' ? 'color' : n.l.v;
        this.map.set(k, n.r);
      } else if (n.t === 'name') this.map.set(n.v, { t: 'name', v: 'true' }); // `discont` sozinho
    }
  }
  get(name: string): Node | undefined {
    return this.map.get(name);
  }
  has(name: string): boolean {
    return this.map.has(name);
  }
  bool(name: string): boolean | undefined {
    const n = this.map.get(name);
    if (!n) return undefined;
    return n.t === 'name' ? n.v === 'true' : undefined;
  }
  word(name: string): string | undefined {
    const n = this.map.get(name);
    if (!n) return undefined;
    if (n.t === 'name' || n.t === 'str') return n.v.toLowerCase();
    if (n.t === 'num') return n.v;
    return undefined;
  }
}

function isOption(n: Node | null): boolean {
  if (!n) return false;
  if (n.t === 'bin' && n.op === '=' && n.l.t === 'name') return OPTION_NAMES.has(n.l.v) && !isRange(n.r);
  return n.t === 'name' && (n.v === 'discont' || n.v === 'filled');
}

function split(args: Arg[]): { pos: Arg[]; opts: Options } {
  const pos: Arg[] = [];
  const opts: Node[] = [];
  for (const a of args) {
    if (isOption(a.node)) opts.push(a.node!);
    else pos.push(a);
  }
  return { pos, opts: new Options(opts) };
}

// ---------------------------------------------------------------- cores e estilos

/** Cores com nome do Maple clássico (valores da tabela de cores do Maple V/6). */
const NAMED: Record<string, string> = {
  aquamarine: '#70DB93', black: '#000000', blue: '#0000FF', navy: '#232375', coral: '#FF7F00',
  cyan: '#00FFFF', brown: '#A62A2A', gold: '#CC7F32', green: '#00FF00', gray: '#C0C0C0', grey: '#C0C0C0',
  khaki: '#9F9F5F', magenta: '#FF00FF', maroon: '#8E236B', orange: '#CC3232', pink: '#BC8F8F',
  plum: '#EAADEA', red: '#FF0000', sienna: '#8E6B23', tan: '#DB9370', turquoise: '#ADEAEA',
  violet: '#4F2F4F', wheat: '#D8D8BF', white: '#FFFFFF', yellow: '#FFFF00',
};

/** Ordem das cores quando há várias curvas sem `color=`. */
const DEFAULT_COLORS = ['#FF0000', '#00B000', '#0000FF', '#FF00FF', '#00A0A0', '#CC7F32', '#000000', '#8E236B'];

const hex = (r: number, g: number, b: number) => '#' + [r, g, b].map((v) => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0')).join('');

function hsv(h: number, s = 1, v = 1): string {
  const f = (n: number) => {
    const k = (n + h * 6) % 6;
    return v - v * s * Math.max(0, Math.min(k, 4 - k, 1));
  };
  return hex(f(5), f(3), f(1));
}

function colorOf(n: Node, ev: Evaluator): string | undefined {
  if (n.t === 'name' || n.t === 'str') {
    const s = n.v.trim();
    if (/^#[0-9a-f]{6}$/i.test(s)) return s.toUpperCase();
    const named = NAMED[s.toLowerCase()];
    if (named) return named;
    return n.t === 'str' ? s : undefined; // nome CSS ("SteelBlue")
  }
  if (n.t === 'call' && n.f.t === 'name' && /^COLOU?R$/.test(n.f.v) && (n.args[0]?.t === 'name' || n.args[0]?.t === 'str')) {
    const vals = n.args.slice(1).map((a) => ev.number(a));
    switch (n.args[0].v.toUpperCase()) {
      case 'RGB': return hex(vals[0], vals[1], vals[2]);
      case 'HUE': return hsv(vals[0]);
      case 'HSV': return hsv(vals[0], vals[1], vals[2]);
    }
  }
  return undefined;
}

/**
 * `color = f(x, y)`: uma expressão das variáveis do gráfico no lugar de uma cor. Vale como o
 * matiz (`HUE`) de cada ponto. `null` se `color` é uma cor, uma lista ou não depende das variáveis.
 */
function colorFunction(opts: Options, ev: Evaluator, vars: readonly string[]): Node | null {
  let n = opts.get('color');
  // `color=x` chega como a palavra "x" (ver `quoteWords`): uma variável do gráfico, não uma cor
  if (n?.t === 'str' && vars.includes(n.v)) n = { t: 'name', v: n.v };
  if (!n || n.t === 'list' || n.t === 'set' || n.t === 'str' || (n.t === 'call' && n.f.t === 'name' && /^COLOU?R$/.test(n.f.v))) return null;
  if (n.t === 'name' && colorOf(n, ev) !== undefined) return null;
  return vars.some((v) => freeIn(n, v)) ? n : null;
}

/** Matiz de 0 a 1 (dá a volta, como o círculo de cores); `NaN` fica `NaN`. */
const wrapHue = (h: number): number => h - Math.floor(h);

/** `color=` como lista de cores, uma por curva (uma cor só vale para todas). */
function colorList(opts: Options, ev: Evaluator, name = 'color'): string[] | undefined {
  const n = opts.get(name);
  if (!n) return undefined;
  const items = n.t === 'list' || n.t === 'set' ? n.items : [n];
  const cs = items.map((i) => colorOf(i, ev)).filter((c): c is string => c !== undefined);
  return cs.length > 0 ? cs : undefined;
}

const LINESTYLES: Record<string, LineStyle> = {
  '1': 'solid', '2': 'dot', '3': 'dash', '4': 'dashdot', solid: 'solid', dot: 'dot', dash: 'dash', dashdot: 'dashdot',
  longdash: 'dash', spacedash: 'dash', spacedot: 'dot',
};
const SYMBOLS: Record<string, Symbol> = {
  point: 'point', box: 'box', cross: 'cross', circle: 'circle', diamond: 'diamond', solidcircle: 'solidcircle',
  solidbox: 'solidbox', soliddiamond: 'soliddiamond', asterisk: 'asterisk', default: 'diamond',
};

interface CurveStyle {
  colors?: string[];
  thickness: number;
  linestyle: LineStyle;
  style: 'line' | 'point';
  symbol: Symbol;
  symbolsize: number;
  legends?: string[];
}

function curveStyle(opts: Options, ev: Evaluator, defaultStyle: 'line' | 'point'): CurveStyle {
  const st = opts.word('style');
  const legend = opts.get('legend');
  return {
    colors: colorList(opts, ev),
    thickness: opts.has('thickness') ? ev.number(opts.get('thickness')!) : 0,
    linestyle: LINESTYLES[opts.word('linestyle') ?? 'solid'] ?? 'solid',
    style: st === 'point' ? 'point' : st === 'line' || st === 'patch' || st === 'patchnogrid' ? 'line' : defaultStyle,
    symbol: SYMBOLS[opts.word('symbol') ?? 'default'] ?? 'diamond',
    symbolsize: opts.has('symbolsize') ? ev.number(opts.get('symbolsize')!) : 10,
    legends: legend ? (legend.t === 'list' ? legend.items : [legend]).map(textOf) : undefined,
  };
}

function makeCurve(xy: number[], s: CurveStyle, k: number, total: number): Curve {
  const colors = s.colors;
  const color = colors ? colors[Math.min(k, colors.length - 1)] : total === 1 ? DEFAULT_COLORS[0] : DEFAULT_COLORS[k % DEFAULT_COLORS.length];
  return {
    style: s.style,
    xy,
    color,
    thickness: s.thickness,
    linestyle: s.linestyle,
    symbol: s.symbol,
    symbolsize: s.symbolsize,
    ...(s.legends?.[k] ? { legend: s.legends[k] } : {}),
  };
}

/** Texto de um rótulo/título: string, nome ou expressão. */
function textOf(n: Node): string {
  if (n.t === 'str' || n.t === 'name') return n.v;
  return printNode(n).replace(/[()]/g, (c) => c); // expressão: forma linear
}

// ---------------------------------------------------------------- avaliação numérica

/** Números e funções: compilado quando possível, senão Giac em lote. */
class Evaluator {
  constructor(private readonly host: PlotHost) {}

  number(n: Node): number {
    const f = compileNode(n, []);
    if (f) return f();
    const r = this.host.giac(`evalf(${printNode(n)})`);
    return toNumber(r);
  }

  /** f(v) para uma lista de valores de `v` (nomes) — compilado ou pelo Giac. */
  fn1(n: Node, v: string): (xs: number[]) => number[] {
    const f = compileNode(n, [v]);
    if (f) return (xs) => xs.map((x) => f(x));
    const text = printNode(n);
    return (xs) => giacList(this.host.giac(`${P}samp(${text},${v},[${xs.map(numText).join(',')}])`), xs.length);
  }

  fn2(n: Node, u: string, v: string): (pts: [number, number][]) => number[] {
    const f = compileNode(n, [u, v]);
    if (f) return (pts) => pts.map(([a, b]) => f(a, b));
    const text = printNode(n);
    return (pts) => giacList(this.host.giac(`${P}samp2(${text},${u},${v},[${pts.map(([a, b]) => `[${numText(a)},${numText(b)}]`).join(',')}])`), pts.length);
  }

  /**
   * Expressão entre aspas (`plot('rhs(sol(t)[2])', t=0..1)`): chega como texto e é avaliada
   * ponto a ponto, como no Maple, montando `(t -> expr)(valor)` no Giac.
   */
  quoted(text: string, v: string): (xs: number[]) => number[] {
    // o parâmetro ganha outro nome: no Giac o valor de um parâmetro `t` vazaria para dentro
    // de sol(t) (o sistema guardado também usa o nome t)
    const body = tokenize(text).map((tk) => (tk.kind === 'name' && tk.text === v ? `${P}qv` : tk.text)).join('');
    const lit = `"${body.replace(/"/g, '""')}"`;
    return (xs) => giacList(this.host.giac(`${P}sampq(${lit},"${P}qv",[${xs.map(numText).join(',')}])`), xs.length);
  }

  /** Operador (nome de função, `x -> ...` ou texto de `proc`) aplicado a uma lista de valores. */
  op1(a: Arg): (xs: number[]) => number[] {
    const arrow = a.node ? arrowOf(a.node) : null;
    if (arrow && arrow.params.length === 1) return this.fn1(arrow.body, arrow.params[0]);
    if (a.node?.t === 'name') return this.fn1({ t: 'call', f: a.node, args: [{ t: 'name', v: `${P}x` }] }, `${P}x`);
    const text = a.text.replace(/;\s*$/, "");
    return (xs) => giacList(this.host.giac(`${P}sampf(${text},[${xs.map(numText).join(',')}])`), xs.length);
  }

  op2(a: Arg): (pts: [number, number][]) => number[] {
    const arrow = a.node ? arrowOf(a.node) : null;
    if (arrow && arrow.params.length === 2) return this.fn2(arrow.body, arrow.params[0], arrow.params[1]);
    if (a.node?.t === 'name') return this.fn2({ t: 'call', f: a.node, args: [{ t: 'name', v: `${P}x` }, { t: 'name', v: `${P}y` }] }, `${P}x`, `${P}y`);
    const text = a.text.replace(/;\s*$/, "");
    return (pts) => giacList(this.host.giac(`${P}sampf2(${text},[${pts.map(([p, q]) => `[${numText(p)},${numText(q)}]`).join(',')}])`), pts.length);
  }

  /** Procedimento de três variáveis (o texto do `proc`), calculado pelo Giac em lote. */
  proc3(a: Arg): (pts: Vec3[]) => number[] {
    const text = a.text.replace(/;\s*$/, '');
    return (pts) => giacList(this.host.giac(`${P}sampf3(${text},[${pts.map((q) => `[${q.map(numText).join(',')}]`).join(',')}])`), pts.length);
  }

  giac(cmd: string): string {
    return this.host.giac(cmd);
  }
}

function toNumber(s: string): number {
  const t = s.trim();
  return /^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(t) ? Number(t) : NaN;
}

/** Lista de floats devolvida pelo Giac; o que não for número real vira NaN. */
function giacList(raw: string, n: number): number[] {
  const inner = raw.trim().replace(/^\[/, '').replace(/\]$/, '');
  if (raw.startsWith('GIAC_ERROR') || raw.startsWith('"Error')) throw new PlotError(raw.replace(/^GIAC_ERROR:\s*/, '').replace(/\s+/g, ' ').trim());
  const parts = inner === '' ? [] : inner.split(',');
  const out = parts.map(toNumber);
  while (out.length < n) out.push(NaN);
  return out;
}

/** `x -> corpo` ou `(x, y) -> corpo`. */
function arrowOf(n: Node): { params: string[]; body: Node } | null {
  if (n.t !== 'bin' || n.op !== '->') return null;
  const ps = n.l.t === 'seq' ? n.l.items : [n.l];
  if (!ps.every((p) => p.t === 'name')) return null;
  return { params: ps.map((p) => (p as { v: string }).v), body: n.r };
}

const isRange = (n: Node | null | undefined): boolean => n?.t === 'bin' && n.op === '..';

/** `x = a..b` → nome e nós dos extremos. */
function namedRange(n: Node | null | undefined): { v: string; lo: Node; hi: Node } | null {
  if (n?.t === 'bin' && n.op === '=' && n.l.t === 'name' && isRange(n.r)) {
    const r = n.r as Extract<Node, { t: 'bin' }>;
    return { v: n.l.v, lo: r.l, hi: r.r };
  }
  return null;
}

function rangeValues(lo: Node, hi: Node, ev: Evaluator): Range {
  const r: Range = [ev.number(lo), ev.number(hi)];
  if (!r.every(Number.isFinite)) throw new PlotError('the range must be numeric');
  return r;
}

/** `a..b` ou `x=a..b` (só os extremos). */
function anyRange(n: Node | null | undefined, ev: Evaluator): Range | undefined {
  const nr = namedRange(n);
  if (nr) return rangeValues(nr.lo, nr.hi, ev);
  if (n && isRange(n)) {
    const r = n as Extract<Node, { t: 'bin' }>;
    return rangeValues(r.l, r.r, ev);
  }
  return undefined;
}

// ---------------------------------------------------------------- amostragem

const MAX_DEPTH = 6;

/** Amostra f em [a, b]: n intervalos uniformes, refinados onde a curva entorta. */
function sampleFn(f: (xs: number[]) => number[], a: number, b: number, n: number, adaptive: boolean, discont: boolean, logx = false): number[] {
  const map = logx ? (t: number) => 10 ** t : (t: number) => t;
  const ta = logx ? Math.log10(a) : a;
  const tb = logx ? Math.log10(b) : b;
  const ts = Array.from({ length: n + 1 }, (_, i) => ta + ((tb - ta) * i) / n);
  const xs = ts.map(map);
  const ys = f(xs);
  const finite = ys.filter(Number.isFinite);
  const span = finite.length > 0 ? Math.max(...finite) - Math.min(...finite) || 1 : 1;
  const tol = span * 2e-3;
  const out: number[] = [];
  const emit = (x: number, y: number) => out.push(x, y);
  const refine = (t0: number, y0: number, t1: number, y1: number, depth: number) => {
    if (depth >= MAX_DEPTH || !adaptive) {
      if (discont && Number.isFinite(y0) && Number.isFinite(y1) && Math.abs(y1 - y0) > span * 0.25 && depth >= MAX_DEPTH) emit(NaN, NaN);
      emit(map(t1), y1);
      return;
    }
    const tm = (t0 + t1) / 2;
    const [ym] = f([map(tm)]);
    const bothFinite = Number.isFinite(y0) && Number.isFinite(y1);
    const off = bothFinite && Number.isFinite(ym) ? Math.abs(ym - (y0 + y1) / 2) : bothFinite !== Number.isFinite(ym) ? Infinity : 0;
    if (off > tol) {
      refine(t0, y0, tm, ym, depth + 1);
      refine(tm, ym, t1, y1, depth + 1);
    } else {
      if (discont && bothFinite && Math.abs(y1 - y0) > span * 0.25) emit(NaN, NaN);
      emit(map(t1), y1);
    }
  };
  emit(xs[0], ys[0]);
  for (let i = 0; i < n; i++) refine(ts[i], ys[i], ts[i + 1], ys[i + 1], 0);
  return out;
}

/** Curva paramétrica: amostra x(t) e y(t) juntos, refinando pela distância ao ponto médio. */
function sampleParam(fx: (ts: number[]) => number[], fy: (ts: number[]) => number[], a: number, b: number, n: number, adaptive: boolean): number[] {
  const ts = Array.from({ length: n + 1 }, (_, i) => a + ((b - a) * i) / n);
  const xs = fx(ts);
  const ys = fy(ts);
  const fin = (v: number[]) => v.filter(Number.isFinite);
  const sx = Math.max(...fin(xs), 0) - Math.min(...fin(xs), 0) || 1;
  const sy = Math.max(...fin(ys), 0) - Math.min(...fin(ys), 0) || 1;
  const out: number[] = [xs[0], ys[0]];
  const refine = (t0: number, x0: number, y0: number, t1: number, x1: number, y1: number, depth: number) => {
    if (depth < MAX_DEPTH && adaptive) {
      const tm = (t0 + t1) / 2;
      const [xm] = fx([tm]);
      const [ym] = fy([tm]);
      const off = Math.hypot((xm - (x0 + x1) / 2) / sx, (ym - (y0 + y1) / 2) / sy);
      if (!(off <= 2e-3)) {
        if (Number.isFinite(off) || depth < 2) {
          refine(t0, x0, y0, tm, xm, ym, depth + 1);
          refine(tm, xm, ym, t1, x1, y1, depth + 1);
          return;
        }
      }
    }
    out.push(x1, y1);
  };
  for (let i = 0; i < n; i++) refine(ts[i], xs[i], ys[i], ts[i + 1], xs[i + 1], ys[i + 1], 0);
  return out;
}

// ---------------------------------------------------------------- gráficos 2D

function emptyPlot2D(): Plot2D {
  return { dim: 2, curves: [], texts: [], view: {}, labels: ['', ''], axes: 'normal', constrained: false, gridlines: false, log: { x: false, y: false } };
}

/** Opções que valem para o quadro todo. */
function applyFrameOptions(p: Plot2D, opts: Options, ev: Evaluator): void {
  const view = opts.get('view');
  if (view) {
    if (view.t === 'list') {
      const [vx, vy] = view.items;
      if (vx && isRange(vx)) p.view.x = anyRange(vx, ev);
      if (vy && isRange(vy)) p.view.y = anyRange(vy, ev);
    } else if (isRange(view)) p.view.y = anyRange(view, ev);
  }
  const labels = opts.get('labels');
  if (labels?.t === 'list') p.labels = [textOf(labels.items[0] ?? { t: 'str', v: '' }), textOf(labels.items[1] ?? { t: 'str', v: '' })];
  const title = opts.get('title');
  if (title) p.title = textOf(title);
  const axes = opts.word('axes');
  if (axes && ['normal', 'boxed', 'frame', 'none'].includes(axes)) p.axes = axes as Axes;
  const scaling = opts.word('scaling');
  if (scaling) p.constrained = scaling === 'constrained';
  const grid = opts.bool('gridlines');
  if (grid !== undefined) p.gridlines = grid;
}

/** O que vai ser desenhado por um argumento de `plot`. */
type Piece =
  | { t: 'fn'; expr: Arg; v: string | null } // expressão em v, ou operador (v = null)
  | { t: 'param'; x: Node; y: Node; v: string; range: Range }
  | { t: 'points'; xy: number[] };

function pointsOf(n: Node, ev: Evaluator): number[] | null {
  if (n.t !== 'list' || n.items.length === 0) return null;
  if (!n.items.every((i) => i.t === 'list' && i.items.length === 2)) return null;
  const xy: number[] = [];
  for (const i of n.items as Extract<Node, { t: 'list' }>[]) xy.push(ev.number(i.items[0]), ev.number(i.items[1]));
  return xy;
}

function piecesOf(a: Arg, v: string | null, ev: Evaluator): Piece[] {
  const n = a.node;
  if (n?.t === 'list' || n?.t === 'set') {
    const pts = n.t === 'list' ? pointsOf(n, ev) : null;
    if (pts) return [{ t: 'points', xy: pts }];
    const nr = n.t === 'list' && n.items.length === 3 ? namedRange(n.items[2]) : null;
    if (nr) return [{ t: 'param', x: n.items[0], y: n.items[1], v: nr.v, range: rangeValues(nr.lo, nr.hi, ev) }];
    return n.items.flatMap((item) => piecesOf({ text: printNode(item), isString: false, node: item }, v, ev));
  }
  return [{ t: 'fn', expr: a, v }];
}

function buildPlot2D(pos: Arg[], opts: Options, ev: Evaluator, polar = false): Plot2D {
  const p = emptyPlot2D();
  if (pos.length === 0) throw new PlotError('expecting a function to plot');
  const xr = namedRange(pos[1]?.node);
  const v = xr ? xr.v : null;
  let range: Range = xr ? rangeValues(xr.lo, xr.hi, ev) : anyRange(pos[1]?.node, ev) ?? (polar ? [-Math.PI, Math.PI] : [-10, 10]);
  if (range[0] > range[1]) range = [range[1], range[0]];
  const vy = anyRange(pos[2]?.node, ev);
  if (vy) p.view.y = vy;
  const yname = namedRange(pos[2]?.node)?.v;
  const coords = opts.word('coords');
  const isPolar = polar || coords === 'polar';
  const numpoints = opts.has('numpoints') ? Math.max(2, Math.round(ev.number(opts.get('numpoints')!))) : 50;
  const adaptive = opts.word('adaptive') !== 'false';
  const discont = opts.bool('discont') === true;
  const style = curveStyle(opts, ev, 'line');
  const logx = p.log.x;

  const pieces = pos[0].node || pos[0].text ? piecesOf(pos[0], v, ev) : [];
  // uma variável livre sem intervalo: plot(sin(x)) usa x = -10..10
  // como cada curva foi amostrada, para reamostrar no zoom (só se a expressão compila em JS)
  const sources: (CurveSource | undefined)[] = [];
  const xy: number[][] = pieces.map((pc, k) => {
    switch (pc.t) {
      case 'points': return pc.xy;
      case 'param': {
        const fx = ev.fn1(pc.x, pc.v);
        const fy = ev.fn1(pc.y, pc.v);
        const xt = printNode(pc.x), yt = printNode(pc.y);
        const [sx, sy] = isPolar ? [`(${xt})*cos(${yt})`, `(${xt})*sin(${yt})`] : [xt, yt];
        if (compile(sx, [pc.v]) && compile(sy, [pc.v])) sources[k] = { kind: 'param', x: sx, y: sy, v: pc.v, range: pc.range };
        if (isPolar) {
          const r = fx, th = fy;
          return sampleParam((ts) => zip(r(ts), th(ts), (a, b) => a * Math.cos(b)), (ts) => zip(r(ts), th(ts), (a, b) => a * Math.sin(b)), pc.range[0], pc.range[1], Math.max(numpoints, 100), adaptive);
        }
        return sampleParam(fx, fy, pc.range[0], pc.range[1], Math.max(numpoints, 100), adaptive);
      }
      case 'fn': {
        // procedimento de dsolve(..., numeric, output=listprocedure): a trajetória do RK45
        const ode = odeComponent(pc.expr);
        if (ode) return odeTrajectory(ode.id, range, ev).pts.flatMap(([t, y]) => [t, ode.k < 0 ? t : y[ode.k]]);
        const node = pc.expr.node;
        if (node?.t === 'str' && pc.v) {
          return sampleFn(ev.quoted(node.v, pc.v), range[0], range[1], numpoints, false, discont, logx);
        }
        const isOp = pc.v === null || (node !== null && (arrowOf(node) !== null || (node.t === 'name' && node.v !== pc.v && !freeIn(node, pc.v))));
        const f = isOp ? ev.op1(pc.expr) : ev.fn1(node!, pc.v!);
        const body = isOp ? { arrow: node ? arrowOf(node) : null } : null;
        const [bn, bv] = isOp ? (body?.arrow?.params.length === 1 ? [body.arrow.body, body.arrow.params[0]] : [null, null]) : [node, pc.v];
        if (bn && bv && compileNode(bn, [bv])) {
          const rt = printNode(bn);
          sources[k] = isPolar
            ? { kind: 'param', x: `(${rt})*cos(${bv})`, y: `(${rt})*sin(${bv})`, v: bv, range }
            : { kind: 'fn', expr: rt, v: bv, range, n: Math.max(numpoints, 100), adaptive, discont, logx };
        }
        if (isPolar) {
          return sampleParam((ts) => zip(f(ts), ts, (r, t) => r * Math.cos(t)), (ts) => zip(f(ts), ts, (r, t) => r * Math.sin(t)), range[0], range[1], Math.max(numpoints, 100), adaptive);
        }
        return sampleFn(f, range[0], range[1], Math.max(numpoints, 100), adaptive, discont, logx);
      }
    }
  });
  p.curves = xy.map((pts, k) => ({ ...makeCurve(pts, style, k, xy.length), ...(sources[k] ? { source: sources[k] } : {}) }));
  if (opts.bool('filled')) for (const c of p.curves) c.filled = true;
  if (!isPolar && v && pieces.some((pc) => pc.t === 'fn')) {
    p.labels = [v, yname ?? ''];
    if (!pieces.some((pc) => pc.t !== 'fn') && !p.view.x) p.view.x = range;
  }
  applyFrameOptions(p, opts, ev);
  return p;
}

const zip = (a: number[], b: number[], f: (x: number, y: number) => number) => a.map((x, i) => f(x, b[i]));

function freeIn(n: Node, v: string): boolean {
  switch (n.t) {
    case 'name': return n.v === v;
    case 'call': return freeIn(n.f, v) || n.args.some((a) => freeIn(a, v));
    case 'index': return freeIn(n.base, v) || n.args.some((a) => freeIn(a, v));
    case 'list': case 'set': case 'seq': return n.items.some((i) => freeIn(i, v));
    case 'bin': return freeIn(n.l, v) || freeIn(n.r, v);
    case 'neg': case 'not': case 'fact': return freeIn(n.e, v);
    default: return false;
  }
}

function buildPointplot(pos: Arg[], opts: Options, ev: Evaluator, line: boolean): Plot2D {
  const p = emptyPlot2D();
  const style = curveStyle(opts, ev, line ? 'line' : 'point');
  const n = pos[0]?.node;
  if (!n) throw new PlotError('expecting a list of points');
  let xy: number[] | null = n.t === 'list' ? pointsOf(n, ev) : null;
  if (!xy && n.t === 'list' && pos[1]?.node?.t === 'list') {
    // pointplot([x1, x2, ...], [y1, y2, ...])
    const ys = pos[1].node.items;
    xy = n.items.flatMap((x, i) => [ev.number(x), ev.number(ys[i])]);
  } else if (!xy && n.t === 'list') {
    // listplot([y1, y2, ...]) → (1, y1), (2, y2), ...
    xy = n.items.flatMap((y, i) => [i + 1, ev.number(y)]);
  }
  if (!xy) throw new PlotError('expecting a list of points');
  p.curves = [makeCurve(xy, style, 0, 1)];
  applyFrameOptions(p, opts, ev);
  return p;
}

function buildTextplot(pos: Arg[], opts: Options, ev: Evaluator): Plot2D {
  const p = emptyPlot2D();
  const n = pos[0]?.node;
  const items = n?.t === 'list' && n.items[0]?.t === 'list' ? n.items : n ? [n] : [];
  const align = opts.get('align');
  const words = align ? (align.t === 'set' || align.t === 'list' ? align.items : [align]).map((a) => (a.t === 'name' ? a.v.toUpperCase() : '')) : [];
  const color = colorList(opts, ev)?.[0] ?? '#000000';
  for (const it of items) {
    if (it.t !== 'list' || it.items.length < 3) continue;
    const t: Text2D = {
      x: ev.number(it.items[0]),
      y: ev.number(it.items[1]),
      text: textOf(it.items[2]),
      color,
      align: words.includes('LEFT') ? 'right' : words.includes('RIGHT') ? 'left' : 'center',
      valign: words.includes('ABOVE') ? 'above' : words.includes('BELOW') ? 'below' : 'center',
    };
    p.texts.push(t);
  }
  applyFrameOptions(p, opts, ev);
  return p;
}

function buildPolygon(pos: Arg[], opts: Options, ev: Evaluator): Plot2D {
  const p = emptyPlot2D();
  const n = pos[0]?.node;
  if (n?.t !== 'list') throw new PlotError('expecting a list of points');
  const polys = n.items[0]?.t === 'list' && n.items[0].items[0]?.t === 'list' ? n.items : [n];
  const style = curveStyle(opts, ev, 'line');
  p.curves = polys.map((poly, k) => {
    const xy = pointsOf(poly, ev);
    if (!xy) throw new PlotError('expecting a list of points');
    return { ...makeCurve(xy, style, k, polys.length), style: 'polygon' as const, color: style.colors?.[Math.min(k, style.colors.length - 1)] ?? '#FFFF00' };
  });
  applyFrameOptions(p, opts, ev);
  return p;
}

// ---------------------------------------------------------------- implícito e curvas de nível

/** Curva de nível f = level numa grade (marching squares), em linhas separadas por NaN. */
function contourSegments(vals: Float64Array, nx: number, ny: number, xs: number[], ys: number[], level: number): number[] {
  const out: number[] = [];
  const at = (i: number, j: number) => vals[j * nx + i] - level;
  const cross = (x0: number, y0: number, v0: number, x1: number, y1: number, v1: number): [number, number] => {
    const t = v0 / (v0 - v1);
    return [x0 + t * (x1 - x0), y0 + t * (y1 - y0)];
  };
  for (let j = 0; j + 1 < ny; j++) {
    for (let i = 0; i + 1 < nx; i++) {
      const c = [at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)];
      if (!c.every(Number.isFinite)) continue;
      const x0 = xs[i], x1 = xs[i + 1], y0 = ys[j], y1 = ys[j + 1];
      const pts: [number, number][] = [];
      const edges: [number, number, number, number, number, number][] = [
        [x0, y0, c[0], x1, y0, c[1]], [x1, y0, c[1], x1, y1, c[2]], [x1, y1, c[2], x0, y1, c[3]], [x0, y1, c[3], x0, y0, c[0]],
      ];
      for (const e of edges) if ((e[2] < 0) !== (e[5] < 0)) pts.push(cross(...e));
      if (pts.length === 2) out.push(pts[0][0], pts[0][1], pts[1][0], pts[1][1]);
      else if (pts.length === 4) {
        // sela: decide pelo centro
        const mid = (c[0] + c[1] + c[2] + c[3]) / 4;
        const [a, b, cc, d] = pts;
        if ((mid < 0) === (c[0] < 0)) out.push(...a, ...d, ...b, ...cc);
        else out.push(...a, ...b, ...cc, ...d);
      }
    }
  }
  return joinSegments(out, 2);
}

function grid2(opts: Options, ev: Evaluator, dflt: number): [number, number] {
  const g = opts.get('grid');
  if (g?.t === 'list' && g.items.length >= 2) return [Math.max(3, Math.round(ev.number(g.items[0]))), Math.max(3, Math.round(ev.number(g.items[1])))];
  return [dflt, dflt];
}

function sampleGrid(f: (pts: [number, number][]) => number[], xr: Range, yr: Range, nx: number, ny: number) {
  const xs = Array.from({ length: nx }, (_, i) => xr[0] + ((xr[1] - xr[0]) * i) / (nx - 1));
  const ys = Array.from({ length: ny }, (_, j) => yr[0] + ((yr[1] - yr[0]) * j) / (ny - 1));
  const pts: [number, number][] = [];
  for (const y of ys) for (const x of xs) pts.push([x, y]);
  return { xs, ys, vals: Float64Array.from(f(pts)) };
}

/** f(x,y) a partir de `a = b` (→ a - b) ou expressão. */
function implicitExpr(n: Node): Node {
  return n.t === 'bin' && n.op === '=' ? { t: 'bin', op: '-', l: n.l, r: n.r } : n;
}

function buildImplicit(pos: Arg[], opts: Options, ev: Evaluator): Plot2D {
  const p = emptyPlot2D();
  const xr = namedRange(pos[1]?.node);
  const yr = namedRange(pos[2]?.node);
  if (!xr || !yr) throw new PlotError('expecting ranges x = a..b and y = c..d');
  const X = rangeValues(xr.lo, xr.hi, ev);
  const Y = rangeValues(yr.lo, yr.hi, ev);
  const [gx, gy] = grid2(opts, ev, 0);
  const nx = Math.max(gx, 120), ny = Math.max(gy, 120);
  const n = pos[0].node;
  if (!n) throw new PlotError('invalid equation');
  const eqs = n.t === 'set' || n.t === 'list' ? n.items : [n];
  const style = curveStyle(opts, ev, 'line');
  p.curves = eqs.map((eq, k) => {
    const g = sampleGrid(ev.fn2(implicitExpr(eq), xr.v, yr.v), X, Y, nx, ny);
    return makeCurve(contourSegments(g.vals, nx, ny, g.xs, g.ys, 0), style, k, eqs.length);
  });
  p.labels = [xr.v, yr.v];
  p.view = { x: X, y: Y };
  applyFrameOptions(p, opts, ev);
  return p;
}

function buildContour(pos: Arg[], opts: Options, ev: Evaluator): Plot2D {
  const p = emptyPlot2D();
  const xr = namedRange(pos[1]?.node);
  const yr = namedRange(pos[2]?.node);
  if (!xr || !yr || !pos[0].node) throw new PlotError('expecting an expression and ranges x = a..b, y = c..d');
  const X = rangeValues(xr.lo, xr.hi, ev);
  const Y = rangeValues(yr.lo, yr.hi, ev);
  const [gx, gy] = grid2(opts, ev, 0);
  const nx = Math.max(gx, 80), ny = Math.max(gy, 80);
  const g = sampleGrid(ev.fn2(pos[0].node, xr.v, yr.v), X, Y, nx, ny);
  const fin = Array.from(g.vals).filter(Number.isFinite);
  const lo = Math.min(...fin), hi = Math.max(...fin);
  const c = opts.get('contours');
  let levels: number[];
  if (c?.t === 'list') levels = c.items.map((i) => ev.number(i));
  else {
    const k = c ? Math.round(ev.number(c)) : 8;
    levels = Array.from({ length: k }, (_, i) => lo + ((hi - lo) * (i + 1)) / (k + 1));
  }
  const style = curveStyle(opts, ev, 'line');
  p.curves = levels.map((lv, k) => {
    const curve = makeCurve(contourSegments(g.vals, nx, ny, g.xs, g.ys, lv), style, k, levels.length);
    if (!style.colors) curve.color = hsv((0.7 * (1 - (lv - lo) / (hi - lo || 1))) % 1, 1, 0.85);
    return curve;
  });
  p.labels = [xr.v, yr.v];
  p.view = { x: X, y: Y };
  applyFrameOptions(p, opts, ev);
  return p;
}

// ---------------------------------------------------------------- campos de vetores

function arrowsXY(x: number, y: number, dx: number, dy: number, hx: number, hy: number): number[] {
  // cabeça proporcional ao comprimento, com os eixos normalizados pela célula
  const ux = dx / hx, uy = dy / hy;
  const len = Math.hypot(ux, uy);
  if (!(len > 0)) return [];
  const ex = x + dx, ey = y + dy;
  const back = 0.3, wide = 0.15;
  const bx = -ux * back, by = -uy * back;
  const px = -uy * wide, py = ux * wide;
  return [x, y, ex, ey, NaN, NaN, ex + (bx + px) * hx, ey + (by + py) * hy, ex, ey, ex + (bx - px) * hx, ey + (by - py) * hy, NaN, NaN];
}

function buildField(pos: Arg[], opts: Options, ev: Evaluator, gradient: boolean): Plot2D {
  const p = emptyPlot2D();
  const xr = namedRange(pos[1]?.node);
  const yr = namedRange(pos[2]?.node);
  const n = pos[0].node;
  if (!xr || !yr || !n) throw new PlotError('expecting [f, g] and ranges x = a..b, y = c..d');
  let comps: Node[];
  if (gradient) {
    const text = printNode(n);
    comps = [xr.v, yr.v].map((v) => parseGiac(unquoteGiac(ev.giac(`string(diff(${text},${v}))`))));
  } else {
    if (n.t !== 'list' || n.items.length !== 2) throw new PlotError('expecting a list [f, g]');
    comps = n.items;
  }
  const X = rangeValues(xr.lo, xr.hi, ev);
  const Y = rangeValues(yr.lo, yr.hi, ev);
  const [nx, ny] = grid2(opts, ev, 20);
  const fx = ev.fn2(comps[0], xr.v, yr.v);
  const fy = ev.fn2(comps[1], xr.v, yr.v);
  const gx = sampleGrid(fx, X, Y, nx, ny);
  const gy = sampleGrid(fy, X, Y, nx, ny);
  const hx = (X[1] - X[0]) / (nx - 1), hy = (Y[1] - Y[0]) / (ny - 1);
  let maxLen = 0;
  for (let k = 0; k < gx.vals.length; k++) {
    const l = Math.hypot(gx.vals[k] / hx, gy.vals[k] / hy);
    if (Number.isFinite(l)) maxLen = Math.max(maxLen, l);
  }
  const scale = maxLen > 0 ? 0.9 / maxLen : 0;
  const xy: number[] = [];
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const k = j * nx + i;
    const dx = gx.vals[k] * scale, dy = gy.vals[k] * scale;
    if (Number.isFinite(dx) && Number.isFinite(dy)) xy.push(...arrowsXY(gx.xs[i] - dx / 2, gy.ys[j] - dy / 2, dx, dy, hx, hy));
  }
  const style = curveStyle(opts, ev, 'line');
  p.curves = [makeCurve(xy, style, 0, 1)];
  p.labels = [xr.v, yr.v];
  applyFrameOptions(p, opts, ev);
  return p;
}

const unquoteGiac = (s: string) => (s.startsWith('"') && s.endsWith('"') ? s.slice(1, -1).replace(/""/g, '"') : s);

// ---------------------------------------------------------------- EDO numérica

/**
 * Procedimento de output=listprocedure (`(calc_arg)->rhs(calc_odeval(n,calc_arg)[p])`, com
 * ou sem o corpo do auxiliar embutido): sistema n e índice no estado (p = 2 é x(t)).
 */
function odeComponent(a: Arg): { id: number; k: number } | null {
  const m = /odeval\((\d+),calc_arg\)\[(\d+)\]\)\s*$/.exec(a.text) ?? /\((\d+),calc_arg\)\)*\[(\d+)\]\)*\s*;?\s*$/.exec(a.text);
  return m ? { id: Number(m[1]), k: Number(m[2]) - 2 } : null;
}

/** Número do sistema guardado por dsolve(..., numeric), achado no texto do procedimento. */
function odeId(a: Arg): number | null {
  const m = /odeval\((\d+),/.exec(a.text) ?? /\)\((\d+),calc_arg\)/.exec(a.text);
  return m ? Number(m[1]) : null;
}

function giacJson(raw: string): unknown {
  try {
    return JSON.parse(raw.replace(/\bundef\b|[-+]?\binfinity\b/g, 'null').replace(/(?<![\w.])\.(\d)/g, '0.$1'));
  } catch {
    throw new PlotError(raw.replace(/^GIAC_ERROR:\s*/, '').replace(/\s+/g, ' ').trim() || 'unable to integrate the ODE');
  }
}

interface Trajectory {
  t0: number;
  tname: string;
  /** Nomes do estado no Giac (calc_x_0, calc_x_1, ...). */
  names: string[];
  /** [t, [estado]] do início ao fim da faixa pedida. */
  pts: [number, number[]][];
}

/**
 * Um sistema rígido ou um intervalo longo dá dezenas de milhares de passos: ficam os pontos que
 * se afastam do anterior no tempo ou em alguma das funções o bastante para aparecer no desenho.
 */
export function thinTrajectory(pts: [number, number[]][], limit = 2000): [number, number[]][] {
  if (pts.length <= limit) return pts;
  const reach = (values: number[]) => {
    let lo = Infinity, hi = -Infinity;
    for (const v of values) {
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    return hi - lo || 1;
  };
  const dt = reach(pts.map((p) => p[0])) / (limit / 2);
  const dy = pts[0][1].map((_, k) => reach(pts.map((p) => p[1][k])) / (limit / 5));
  const out = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const [t, y] = pts[i];
    const [t1, y1] = out[out.length - 1];
    if (i === pts.length - 1 || Math.abs(t - t1) >= dt || y.some((v, k) => Math.abs(v - y1[k]) >= dy[k])) out.push(pts[i]);
  }
  return out;
}

/** Trajetória do sistema n de dsolve numérico na faixa (ou de t0 a t0+10). */
function odeTrajectory(id: number, range: Range | undefined, ev: Evaluator): Trajectory & { range: Range } {
  const info = giacJson(ev.giac(`[${P}odes[${id}][4], size(${P}odes[${id}][3])]`)) as [number, number];
  const t0 = info[0];
  const names = unquoteGiac(ev.giac(`string(${P}odes[${id}][3])`)).replace(/^\[|\]$/g, '').split(',');
  const tname = unquoteGiac(ev.giac(`string(${P}odes[${id}][2])`));
  const r: Range = range ?? [t0, t0 + 10];
  // do t0 até cada extremo (o odesolve com `curve` devolve os passos do RK45)
  const traj: [number, number[]][] = [];
  const leg = (b: number) => {
    const tol = 1e-9 * Math.max(1, Math.abs(b));
    const [reached, all] = giacJson(ev.giac(`${P}odecurve(${id},${numText(b)})`)) as [number, [number, number[]][]];
    // numa singularidade a curva termina onde a integração parou
    const pts = all.filter(([t, y]) => (b >= t0 ? t <= b + tol : t >= b - tol) && y.every(Number.isFinite));
    // o último passo do RK45 pode passar do extremo: ponto exato no fim
    const last = pts[pts.length - 1]?.[0];
    if (reached === 1 && (last === undefined || Math.abs(last - b) > tol)) {
      pts.push([b, (giacJson(ev.giac(`${P}odeat(${id},${numText(b)})`)) as [number, number[]])[1]]);
    }
    return thinTrajectory(pts);
  };
  if (r[0] < t0) traj.push(...leg(r[0]).reverse());
  if (r[1] > t0) traj.push(...leg(r[1]).slice(r[0] < t0 ? 1 : 0));
  const eps = 1e-9 * Math.max(1, Math.abs(r[0]), Math.abs(r[1])); // o Giac imprime 10 dígitos
  return { t0, tname, names, range: r, pts: traj.filter(([t]) => t >= r[0] - eps && t <= r[1] + eps) };
}

function buildOdeplot(pos: Arg[], opts: Options, ev: Evaluator): PlotFrame {
  const id = pos[0] ? odeId(pos[0]) : null;
  if (id === null) throw new PlotError('the first argument must be the result of dsolve(..., numeric)');
  const { tname, names, pts: inRange } = odeTrajectory(id, anyRange(pos[2]?.node, ev), ev);
  // especificação: [t, x(t)], [x(t), y(t)], [[t, x(t)], [t, y(t)]] ou [t, x(t), y(t)] (3D)
  const spec = pos[1]?.node;
  if (spec?.t !== 'list') throw new PlotError('expecting a list such as [t, x(t)]');
  const curves = spec.items[0]?.t === 'list' ? spec.items : [spec];
  const vars = [tname, ...names];
  const compileSpec = (n: Node): NumFn => {
    const sub = unquoteGiac(ev.giac(`string(${P}odesubs(${id},${printNode(n)}))`));
    const f = compileNode(parseGiac(sub), vars);
    if (!f) throw new PlotError(`cannot evaluate ${printNode(n)} on the solution`);
    return f;
  };
  const style = curveStyle(opts, ev, 'line');
  const fns = (curves as Extract<Node, { t: 'list' }>[]).map((c) => c.items.map(compileSpec));
  const values = (fs: NumFn[]) => inRange.flatMap(([t, y]) => fs.map((f) => f(t, ...y)));
  if (fns[0].length === 3) {
    const p = emptyPlot3D();
    p.lines = fns.map((fs, k) => ({ xyz: values(fs), color: style.colors?.[k] ?? DEFAULT_COLORS[k % DEFAULT_COLORS.length], thickness: style.thickness, style: style.style }));
    p.axes = 'normal';
    applyFrame3D(p, opts, ev);
    return p;
  }
  const p = emptyPlot2D();
  p.curves = fns.map((fs, k) => makeCurve(values(fs), style, k, fns.length));
  const first = curves[0] as Extract<Node, { t: 'list' }>;
  p.labels = first.items.map((n) => labelOf(n)) as [string, string];
  applyFrameOptions(p, opts, ev);
  return p;
}

// ---------------------------------------------------------------- DEtools

/** `y(0)=1`, `D(y)(0)=0` (que o Giac imprime como `(function_diff(y))(0)`) → [j, ordem, ponto, valor]. */
function initialOf(n: Node, fs: string[]): string | null {
  if (n.t !== 'bin' || n.op !== '=' || n.l.t !== 'call' || n.l.args.length !== 1) return null;
  let f = n.l.f;
  let order = 0;
  while (f.t === 'call' && f.f.t === 'name' && (f.f.v === 'function_diff' || f.f.v === 'D') && f.args.length === 1) {
    order++;
    f = f.args[0];
  }
  if (f.t !== 'name') return null;
  const j = fs.indexOf(f.v);
  if (j < 0) return null;
  return `[${j + 1},${order},${printNode(n.l.args[0])},${printNode(n.r)}]`;
}

/**
 * DEplot / phaseportrait / dfieldplot: campo de direções (sistemas de 1ª ordem com uma ou
 * duas funções) e curvas solução a partir das condições iniciais.
 */
function buildDEplot(pos: Arg[], opts: Options, ev: Evaluator, field: boolean): Plot2D {
  const eqNode = pos[0]?.node, varsNode = pos[1]?.node;
  if (!eqNode || !varsNode) throw new PlotError('expecting the differential equations and the unknown functions');
  const eqs = eqNode.t === 'set' || eqNode.t === 'list' ? eqNode.items : [eqNode];
  const fnodes = varsNode.t === 'set' || varsNode.t === 'list' ? varsNode.items : [varsNode];
  const fs: string[] = [];
  let t = '';
  for (const f of fnodes) {
    if (f.t !== 'call' || f.f.t !== 'name' || f.args.length !== 1 || f.args[0].t !== 'name') throw new PlotError('the unknowns must be functions such as y(x)');
    fs.push(f.f.v);
    t = f.args[0].v;
  }
  const tr = namedRange(pos[2]?.node);
  const T = tr ? rangeValues(tr.lo, tr.hi, ev) : undefined;
  const ranges = new Map<string, Range>();
  const inits: Node[][] = [];
  for (const raw of pos.slice(3)) {
    // as condições iniciais chegam como texto (ver compat/shims/plots.ts)
    const a = raw.node?.t === 'str' && raw.node.v.trim().startsWith('[') ? { ...raw, node: parseGiac(raw.node.v) } : raw;
    const nr = namedRange(a.node);
    if (nr) ranges.set(nr.v, rangeValues(nr.lo, nr.hi, ev));
    else if (a.node?.t === 'list' || a.node?.t === 'set') {
      for (const it of a.node.items) inits.push(it.t === 'list' || it.t === 'set' ? it.items : [it]);
    }
  }
  const system = (ics: string[]) => {
    const r = ev.giac(`${P}dsnum([${eqs.map(printNode).join(',')}],[${fs.join(',')}],${t},[${ics.join(',')}],2,[])`);
    const id = Number(r);
    if (!Number.isInteger(id)) throw new PlotError(r.replace(/^GIAC_ERROR:\s*/, '').replace(/.*Error:\s*/s, '').trim() || 'unable to convert the equations to a first order system');
    return id;
  };
  const icsOf = (init: Node[]): string[] => {
    // forma antiga: [t0, y0] ou [t0, x0, y0]
    if (init.every((n) => compileNode(n, []) !== null) && init.length === fs.length + 1) {
      return fs.map((_, j) => `[${j + 1},0,${printNode(init[0])},${printNode(init[j + 1])}]`);
    }
    return init.map((n) => {
      const ic = initialOf(n, fs);
      if (!ic) throw new PlotError(`invalid initial condition ${printNode(n)}`);
      return ic;
    });
  };
  const trajectories = inits.map((init) => odeTrajectory(system(icsOf(init)), T, ev));
  const base = trajectories.length > 0 ? null : system([]);
  const names = trajectories[0]?.names ?? unquoteGiac(ev.giac(`string(${P}odes[${base}][3])`)).replace(/^\[|\]$/g, '').split(',');
  const tname = t;

  // cena: [t, y] para uma função, [x, y] para sistemas
  const sceneNode = opts.get('scene');
  const scene = sceneNode?.t === 'list' ? sceneNode.items.map((n) => (n.t === 'call' && n.f.t === 'name' ? n.f.v : n.t === 'name' ? n.v : '')) : fs.length === 1 ? [tname, fs[0]] : [fs[0], fs[1]];
  const coord = (name: string): ((tt: number, y: number[]) => number) => {
    if (name === tname) return (tt) => tt;
    const k = names.indexOf(`${P}${name}_0`);
    if (k < 0) throw new PlotError(`${name} is not one of the unknowns`);
    return (_tt, y) => y[k];
  };
  const [cx, cy] = scene.map(coord);
  const lineColors = colorList(opts, ev, 'linecolor');
  const style = curveStyle(opts, ev, 'line');
  const curves: Curve[] = trajectories.map((tj, k) => {
    const xy = tj.pts.flatMap(([tt, y]) => [cx(tt, y), cy(tt, y)]);
    return { ...makeCurve(xy, style, k, trajectories.length), color: lineColors ? lineColors[Math.min(k, lineColors.length - 1)] : '#0000FF' };
  });

  // região: faixas dadas ou a extensão das curvas
  const extent = (f: (c: Curve) => number[]): Range | undefined => {
    const v = curves.flatMap(f).filter(Number.isFinite);
    return v.length > 0 ? [Math.min(...v), Math.max(...v)] : undefined;
  };
  const X = ranges.get(scene[0]) ?? (scene[0] === tname ? T : undefined) ?? extent((c) => c.xy.filter((_, i) => i % 2 === 0));
  const Y = ranges.get(scene[1]) ?? extent((c) => c.xy.filter((_, i) => i % 2 === 1));
  const p = emptyPlot2D();
  p.labels = [scene[0], scene[1]];
  if (ranges.has(scene[0]) || scene[0] === tname) p.view.x = X;
  if (ranges.has(scene[1])) p.view.y = Y;

  const arrowsWord = opts.word('arrows') ?? 'small';
  const firstOrder = names.every((n) => n.endsWith('_0'));
  if (field && arrowsWord !== 'none' && firstOrder && fs.length <= 2 && X && Y) {
    const sysId = base ?? lastOdeId(ev);
    const F = parseGiac(unquoteGiac(ev.giac(`string(${P}odes[${sysId}][1])`)));
    if (F.t !== 'list') throw new PlotError('unable to build the direction field');
    const fns = F.items.map((n) => compileNode(n, [tname, ...names]));
    if (fns.every((f): f is NumFn => f !== null)) {
      const tFix = T?.[0] ?? 0;
      const dir = (x: number, y: number): [number, number] => {
        if (fs.length === 1) return [1, fns[0](x, y)];
        const state = scene[0] === fs[0] ? [x, y] : [y, x];
        const v = [fns[0](tFix, ...state), fns[1](tFix, ...state)];
        return scene[0] === fs[0] ? [v[0], v[1]] : [v[1], v[0]];
      };
      const dg = opts.get('dirgrid');
      const [nx, ny] = dg?.t === 'list' ? [ev.number(dg.items[0]), ev.number(dg.items[1])].map(Math.round) : [20, 20];
      const hx = (X[1] - X[0]) / nx, hy = (Y[1] - Y[0]) / ny;
      const len = arrowsWord === 'large' ? 0.95 : arrowsWord === 'medium' ? 0.85 : 0.7;
      const xy: number[] = [];
      for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
        const x = X[0] + (i + 0.5) * hx, y = Y[0] + (j + 0.5) * hy;
        const [dx, dy] = dir(x, y);
        const n = Math.hypot(dx / hx, dy / hy);
        if (!(n > 0) || !Number.isFinite(n)) continue;
        const ux = (dx / n) * len, uy = (dy / n) * len;
        if (arrowsWord === 'line') xy.push(x - ux * hx / 2, y - uy * hy / 2, x + ux * hx / 2, y + uy * hy / 2, NaN, NaN);
        else xy.push(...arrowsXY(x - (ux * hx) / 2, y - (uy * hy) / 2, ux * hx, uy * hy, hx, hy));
      }
      const arrowColor = colorList(opts, ev)?.[0] ?? '#FF0000';
      p.curves.push({ ...makeCurve(xy, { ...style, linestyle: 'solid', thickness: 0 }, 0, 1), color: arrowColor });
    }
  }
  p.curves.push(...curves);
  applyFrameOptions(p, opts, ev);
  return p;
}

/** Número do último sistema guardado por dsolve numérico. */
function lastOdeId(ev: Evaluator): number {
  return Number(ev.giac(`size(${P}odes)`));
}

/** complexplot(f(x), x=a..b): parte real × parte imaginária; ou uma lista de números complexos. */
function buildComplexplot(pos: Arg[], opts: Options, ev: Evaluator): Plot2D {
  const n = pos[0]?.node;
  if (!n) throw new PlotError('expecting a complex expression');
  const re = (e: Node): Node => ({ t: 'call', f: { t: 'name', v: 're' }, args: [e] });
  const im = (e: Node): Node => ({ t: 'call', f: { t: 'name', v: 'im' }, args: [e] });
  const xr = namedRange(pos[1]?.node);
  if (!xr) {
    if (n.t !== 'list') throw new PlotError('expecting a range x = a..b');
    const p = emptyPlot2D();
    p.curves = [makeCurve(n.items.flatMap((z) => [ev.number(re(z)), ev.number(im(z))]), curveStyle(opts, ev, 'line'), 0, 1)];
    applyFrameOptions(p, opts, ev);
    return p;
  }
  const param: Node = { t: 'list', items: [re(n), im(n), pos[1].node!] };
  return buildPlot2D([{ text: printNode(param), isString: false, node: param }], opts, ev);
}

function buildDensity(pos: Arg[], opts: Options, ev: Evaluator): Plot2D {
  const p = emptyPlot2D();
  const xr = namedRange(pos[1]?.node);
  const yr = namedRange(pos[2]?.node);
  if (!xr || !yr || !pos[0].node) throw new PlotError('expecting an expression and ranges x = a..b, y = c..d');
  const X = rangeValues(xr.lo, xr.hi, ev);
  const Y = rangeValues(yr.lo, yr.hi, ev);
  const [nx, ny] = grid2(opts, ev, 25);
  const hx = (X[1] - X[0]) / nx, hy = (Y[1] - Y[0]) / ny;
  const centers: [number, number][] = [];
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) centers.push([X[0] + (i + 0.5) * hx, Y[0] + (j + 0.5) * hy]);
  const vals = ev.fn2(pos[0].node, xr.v, yr.v)(centers);
  const fin = vals.filter(Number.isFinite);
  const lo = Math.min(...fin), hi = Math.max(...fin);
  const colorstyle = opts.word('colorstyle');
  p.curves = centers.flatMap(([x, y], k) => {
    const v = vals[k];
    if (!Number.isFinite(v)) return [];
    const t = (v - lo) / (hi - lo || 1);
    const color = colorstyle === 'hue' ? hsv(0.75 * (1 - t)) : hex(t, t, t);
    const xy = [x - hx / 2, y - hy / 2, x + hx / 2, y - hy / 2, x + hx / 2, y + hy / 2, x - hx / 2, y + hy / 2];
    return [{ style: 'polygon' as const, xy, color, thickness: 0, linestyle: 'solid' as const, symbol: 'point' as const, symbolsize: 1, outline: false }];
  });
  p.labels = [xr.v, yr.v];
  p.view = { x: X, y: Y };
  applyFrameOptions(p, opts, ev);
  return p;
}

/** arrow(u, v): seta de u até u + v (só v: a partir da origem). */
function buildArrow(pos: Arg[], opts: Options, ev: Evaluator): Plot2D {
  const vec = (a: Arg | undefined): [number, number] | null => (a?.node?.t === 'list' && a.node.items.length === 2 ? [ev.number(a.node.items[0]), ev.number(a.node.items[1])] : null);
  const u = vec(pos[0]);
  const v = vec(pos[1]);
  if (!u) throw new PlotError('expecting a vector [a, b]');
  const [base, dir] = v ? [u, v] : [[0, 0] as [number, number], u];
  const len = Math.hypot(dir[0], dir[1]) || 1;
  const p = emptyPlot2D();
  p.curves = [makeCurve(arrowsXY(base[0], base[1], dir[0], dir[1], len, len), curveStyle(opts, ev, 'line'), 0, 1)];
  applyFrameOptions(p, opts, ev);
  return p;
}

/** Rótulo de eixo do odeplot: `x(t)` → `x`. */
function labelOf(n: Node): string {
  if (n.t === 'call' && n.f.t === 'name' && n.args.length === 1) return n.f.v;
  return n.t === 'name' ? n.v : printNode(n);
}

// ---------------------------------------------------------------- 3D

function emptyPlot3D(): Plot3D {
  return { dim: 3, surfaces: [], lines: [], style: 'patch', axes: 'none', labels: ['', '', ''], orientation: [45, 45], constrained: false, view: {} };
}

function applyFrame3D(p: Plot3D, opts: Options, ev: Evaluator): void {
  const st = opts.word('style');
  if (st && ['patch', 'patchnogrid', 'wireframe', 'hidden', 'point', 'contour', 'patchcontour'].includes(st)) p.style = st as Style3D;
  if (st === 'line') p.style = 'wireframe';
  const axes = opts.word('axes');
  if (axes && ['normal', 'boxed', 'frame', 'none'].includes(axes)) p.axes = axes as Axes;
  const o = opts.get('orientation');
  if (o?.t === 'list' && o.items.length >= 2) p.orientation = [ev.number(o.items[0]), ev.number(o.items[1])];
  const labels = opts.get('labels');
  if (labels?.t === 'list') p.labels = [0, 1, 2].map((i) => (labels.items[i] ? textOf(labels.items[i]) : '')) as [string, string, string];
  const title = opts.get('title');
  if (title) p.title = textOf(title);
  if (opts.word('scaling')) p.constrained = opts.word('scaling') === 'constrained';
  const view = opts.get('view');
  if (view?.t === 'list') {
    const [a, b, c] = view.items;
    if (a && isRange(a)) p.view.x = anyRange(a, ev);
    if (b && isRange(b)) p.view.y = anyRange(b, ev);
    if (c && isRange(c)) p.view.z = anyRange(c, ev);
  } else if (view && isRange(view)) p.view.z = anyRange(view, ev);
  applyLighting(p, opts, ev);
  if (st === 'contour' || st === 'patchcontour') addContours(p, opts, ev, st === 'contour');
}

/** `shading` (vale para as superfícies), `lightmodel`, `light=[phi,theta,r,g,b]` e `ambientlight`. */
function applyLighting(p: Plot3D, opts: Options, ev: Evaluator): void {
  const shading = opts.word('shading');
  if (shading && (SHADINGS as readonly string[]).includes(shading)) for (const s of p.surfaces) s.shading = shading as Shading;
  const model = opts.word('lightmodel');
  if (model && /^(none|light[1-4])$/.test(model)) p.lightmodel = model as Lighting['lightmodel'];
  const numbers = (name: string, count: number): number[] | undefined => {
    const n = opts.get(name);
    if (n?.t !== 'list' || n.items.length !== count) return undefined;
    return n.items.map((i) => ev.number(i));
  };
  const light = numbers('light', 5);
  // a lista é nova: o quadro copiado pelo display divide as antigas com o original
  if (light) p.lights = [...(p.lights ?? []), light as NonNullable<Lighting['lights']>[number]];
  const ambient = numbers('ambientlight', 3);
  if (ambient) p.ambient = ambient as Lighting['ambient'];
}

/**
 * Curvas de nível sobre as superfícies, na altura de cada nível (`contours=` número ou lista).
 * `colored`: cor pela altura (ou `color=`); senão pretas, sobre a superfície pintada.
 */
function addContours(p: Plot3D, opts: Options, ev: Evaluator, colored: boolean): void {
  let lo = Infinity, hi = -Infinity;
  for (const s of p.surfaces) {
    for (let i = 2; i < s.xyz.length; i += 3) {
      const z = s.xyz[i];
      if (!Number.isFinite(z)) continue;
      if (z < lo) lo = z;
      if (z > hi) hi = z;
    }
  }
  if (!(lo <= hi)) return;
  const c = opts.get('contours');
  let levels: number[];
  if (c?.t === 'list') levels = c.items.map((i) => ev.number(i));
  else {
    const k = c ? Math.max(1, Math.round(ev.number(c))) : 10;
    levels = Array.from({ length: k }, (_, i) => lo + ((hi - lo) * (i + 1)) / (k + 1));
  }
  const colors = colorList(opts, ev);
  const thickness = opts.has('thickness') ? ev.number(opts.get('thickness')!) : 0;
  levels.forEach((level, k) => {
    const xyz = p.surfaces.flatMap((s) => surfaceContour(s, level));
    if (xyz.length === 0) return;
    const color = !colored ? '#000000' : colors ? colors[k % colors.length] : hsv((0.7 * (1 - (level - lo) / (hi - lo || 1))) % 1, 1, 0.85);
    p.lines.push({ xyz, color, thickness, style: 'line' });
  });
}

function buildPlot3D(pos: Arg[], opts: Options, ev: Evaluator, points = 25): Plot3D {
  const p = emptyPlot3D();
  const n = pos[0]?.node;
  const ur = namedRange(pos[1]?.node);
  const vr = namedRange(pos[2]?.node);
  const [nu, nv] = grid2(opts, ev, points);
  const colorNode = ur && vr ? colorFunction(opts, ev, [ur.v, vr.v]) : null;
  const color = colorNode ? undefined : colorList(opts, ev);
  const coords = opts.word('coords');
  const surfaces: Surface[] = [];
  const hueAt = colorNode ? pointFn2(colorNode, ur!.v, vr!.v, ev) : null;
  const addSurface = (fx: (u: number, v: number) => [number, number, number], U: Range, V: (u: number) => Range, k: number) => {
    const xyz: number[] = [];
    const hue: number[] = [];
    for (let i = 0; i < nu; i++) {
      const u = U[0] + ((U[1] - U[0]) * i) / (nu - 1);
      const vv = V(u);
      for (let j = 0; j < nv; j++) {
        const v = vv[0] + ((vv[1] - vv[0]) * j) / (nv - 1);
        xyz.push(...fx(u, v));
        if (hueAt) hue.push(wrapHue(hueAt(u, v)));
      }
    }
    surfaces.push({ nu, nv, xyz, ...(color ? { color: color[Math.min(k, color.length - 1)] } : {}), ...(hueAt ? { hue } : {}) });
  };
  if (!n) throw new PlotError('expecting a function to plot');
  if (ur && vr) {
    const U = rangeValues(ur.lo, ur.hi, ev);
    // a faixa de v pode depender de u: plot3d(f, x=0..1, y=0..x)
    const vlo = compileNode(vr.lo, [ur.v]), vhi = compileNode(vr.hi, [ur.v]);
    const V = vlo && vhi ? (u: number) => [vlo(u), vhi(u)] as Range : (() => { const r = rangeValues(vr.lo, vr.hi, ev); return () => r; })();
    const items = n.t === 'set' || (n.t === 'list' && n.items.length !== 3) ? n.items : [n];
    items.forEach((item, k) => {
      if (item.t === 'list' && item.items.length === 3) {
        const fs = item.items.map((c) => pointFn2(c, ur.v, vr.v, ev));
        addSurface((u, v) => toCartesian([fs[0](u, v), fs[1](u, v), fs[2](u, v)], coords), U, V, k);
      } else {
        const f = pointFn2(item, ur.v, vr.v, ev);
        addSurface((u, v) => toCartesian(coords ? [u, v, f(u, v)] : [u, v, f(u, v)], coords), U, V, k);
      }
    });
    if (!coords) p.labels = [ur.v, vr.v, ''];
  } else {
    // forma de operador: plot3d(f, a..b, c..d)
    const U = anyRange(pos[1]?.node, ev), Vr = anyRange(pos[2]?.node, ev);
    if (!U || !Vr) throw new PlotError('expecting ranges');
    const f = ev.op2(pos[0]);
    const pts: [number, number][] = [];
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) pts.push([U[0] + ((U[1] - U[0]) * i) / (nu - 1), Vr[0] + ((Vr[1] - Vr[0]) * j) / (nv - 1)]);
    const zs = f(pts);
    surfaces.push({ nu, nv, xyz: pts.flatMap(([u, v], k) => [u, v, zs[k]]) });
  }
  p.surfaces = surfaces;
  applyFrame3D(p, opts, ev);
  return p;
}

/**
 * contourplot3d: só as curvas de nível, cada uma na sua altura. Com `filled=true` ou
 * `style=patchcontour` a superfície vai junto; outro `style` desenha como o plot3d.
 */
function buildContourplot3D(pos: Arg[], opts: Options, ev: Evaluator): Plot3D {
  const p = buildPlot3D(pos, opts, ev, 49); // grade mais fina: as curvas saem lisas
  const style = opts.word('style');
  const filled = opts.bool('filled') === true;
  if (style === undefined) addContours(p, opts, ev, !filled);
  if (style === undefined && filled) p.style = 'patchcontour';
  else if (style === undefined || style === 'contour') {
    p.surfaces = [];
    p.style = 'patch';
  }
  return p;
}

/**
 * tubeplot([x, y, z], t=a..b, radius=r) ou vários: tubeplot({[x, y, z, t=a..b, radius=r], ...}).
 * O que vier dentro da lista de uma curva vale só para ela.
 */
function buildTubeplot(pos: Arg[], opts: Options, ev: Evaluator): Plot3D {
  const p = emptyPlot3D();
  const first = pos[0]?.node;
  if (first?.t !== 'list' && first?.t !== 'set') throw new PlotError('expecting a space curve [x, y, z]');
  const curves = first.items.every((i) => i.t === 'list') ? first.items : [first];
  const colors = colorList(opts, ev);
  p.surfaces = curves.map((curve, k) => {
    if (curve.t !== 'list' || curve.items.length < 3) throw new PlotError('expecting a space curve [x, y, z]');
    const local = new Options(curve.items.slice(3));
    const option = (name: string) => local.get(name) ?? opts.get(name);
    const range = [...curve.items.slice(3), pos[1]?.node].map((n) => namedRange(n)).find((r) => r !== null);
    if (!range) throw new PlotError('expecting a range t = a..b');
    const [a, b] = rangeValues(range.lo, range.hi, ev);
    const count = (name: string, dflt: number, min: number) => {
      const n = option(name);
      return n ? Math.max(min, Math.round(ev.number(n))) : dflt;
    };
    const num = count('numpoints', 50, 2);
    const sides = count('tubepoints', 10, 3);
    const ts = Array.from({ length: num }, (_, i) => a + ((b - a) * i) / (num - 1));
    const h = (b - a) * 1e-6;
    const fs = curve.items.slice(0, 3).map((c) => ev.fn1(c, range.v));
    const at = (values: number[]): Vec3[] => {
      const cs = fs.map((f) => f(values));
      return values.map((_, i) => [cs[0][i], cs[1][i], cs[2][i]]);
    };
    const here = at(ts);
    const before = at(ts.map((t) => t - h));
    const after = at(ts.map((t) => t + h));
    // tangente por diferenças; onde a curva acaba (raiz, logaritmo), só do lado que existe
    const tangents = here.map((q, i): Vec3 => {
      const l = before[i].every(Number.isFinite) ? before[i] : q;
      const r = after[i].every(Number.isFinite) ? after[i] : q;
      return [r[0] - l[0], r[1] - l[1], r[2] - l[2]];
    });
    const radius = option('radius');
    const radii = radius ? ev.fn1(radius, range.v)(ts) : ts.map(() => 1);
    // color = f(t): um matiz por anel do tubo
    const along = colorFunction(local.get('color') ? local : opts, ev, [range.v]);
    const color = along ? undefined : colorList(local, ev)?.[0] ?? colors?.[Math.min(k, colors.length - 1)];
    const hue = along ? ev.fn1(along, range.v)(ts).flatMap((h) => Array.from({ length: sides + 1 }, () => wrapHue(h))) : null;
    return { ...tubeSurface(here, tangents, radii, sides), ...(color ? { color } : {}), ...(hue ? { hue } : {}) };
  });
  applyFrame3D(p, opts, ev);
  return p;
}

/**
 * implicitplot3d(f = 0, x=a..b, y=c..d, z=p..q), uma equação ou várias; também na forma de
 * operador, implicitplot3d(f, a..b, c..d, p..q). `grid=[l,m,n]` pontos em cada direção.
 */
function buildImplicit3D(pos: Arg[], opts: Options, ev: Evaluator): Plot3D {
  const p = emptyPlot3D();
  const first = pos[0]?.node;
  const named = [1, 2, 3].map((i) => namedRange(pos[i]?.node));
  const operator = named.every((r) => r === null);
  const boxes = [1, 2, 3].map((i) => anyRange(pos[i]?.node, ev));
  // um procedimento chega como texto, sem nó: vale só na forma de operador
  if (!pos[0] || (!first && !operator) || boxes.some((r) => !r) || (!operator && named.some((r) => r === null))) {
    throw new PlotError('expecting an equation and ranges x = a..b, y = c..d, z = p..q');
  }
  const dflt = opts.has('numpoints') ? Math.cbrt(ev.number(opts.get('numpoints')!)) : 20;
  const grid = opts.get('grid');
  const [xs, ys, zs] = boxes.map((range, d) => {
    const asked = grid?.t === 'list' && grid.items.length === 3 ? ev.number(grid.items[d]) : dflt;
    const n = Math.max(2, Math.min(100, Math.round(asked)));
    const [a, b] = range!;
    return Array.from({ length: n }, (_, i) => a + ((b - a) * i) / (n - 1));
  });
  const colors = colorList(opts, ev);
  const plane: [number, number][] = [];
  for (const b of ys) for (const a of xs) plane.push([a, b]);
  /** Valores no plano z = zs[k] de uma equação (ou de um procedimento, sem nó). */
  const sampler = (item: Node | null): ((c: number) => ArrayLike<number>) => {
    if (!item) {
      const f = ev.proc3(pos[0]);
      return (c) => f(plane.map(([a, b]) => [a, b, c]));
    }
    let names = operator ? [`${P}x`, `${P}y`, `${P}z`] : named.map((r) => r!.v);
    let f = implicitExpr(item);
    if (operator) {
      const arrow = arrowOf(item);
      if (arrow && arrow.params.length === 3) {
        names = arrow.params;
        f = implicitExpr(arrow.body);
      } else if (item.t === 'name') f = { t: 'call', f: item, args: names.map((v): Node => ({ t: 'name', v })) };
      else throw new PlotError('expecting a function of three variables');
    }
    const compiled = compileNode(f, names);
    if (compiled) return (c) => plane.map(([a, b]) => compiled(a, b, c));
    // o que não compila vai ao Giac, um plano por vez
    return (c) => ev.fn2(substitute(f, new Map([[names[2], c]])), names[0], names[1])(plane);
  };
  const items = !first ? [null] : first.t === 'set' || first.t === 'list' ? first.items : [first];
  p.surfaces = items.map((item, k) => {
    const at = sampler(item);
    const values = new Float64Array(plane.length * zs.length);
    zs.forEach((c, i) => values.set(at(c), i * plane.length));
    const color = colors?.[Math.min(k, colors.length - 1)];
    return { nu: 0, nv: 0, ...isosurface(values, xs, ys, zs), ...(color ? { color } : {}) };
  });
  if (!operator) p.labels = named.map((r) => r!.v) as [string, string, string];
  applyFrame3D(p, opts, ev);
  return p;
}

/** f(u, v) avaliado ponto a ponto (compilado, ou pelo Giac numa grade, guardado em cache). */
function pointFn2(n: Node, u: string, v: string, ev: Evaluator): (a: number, b: number) => number {
  const f = compileNode(n, [u, v]);
  if (f) return f;
  const batch = ev.fn2(n, u, v);
  const cache = new Map<string, number>();
  return (a, b) => {
    const k = `${a},${b}`;
    if (!cache.has(k)) cache.set(k, batch([[a, b]])[0]);
    return cache.get(k)!;
  };
}

function toCartesian([a, b, c]: [number, number, number], coords?: string): [number, number, number] {
  switch (coords) {
    case 'spherical': return [c * Math.cos(a) * Math.sin(b), c * Math.sin(a) * Math.sin(b), c * Math.cos(b)];
    case 'cylindrical': return [c * Math.cos(a), c * Math.sin(a), b];
    default: return [a, b, c];
  }
}

function buildSpacecurve(pos: Arg[], opts: Options, ev: Evaluator): Plot3D {
  const p = emptyPlot3D();
  p.axes = 'normal';
  const n = pos[0]?.node;
  const style = curveStyle(opts, ev, 'line');
  const tr = namedRange(pos[1]?.node) ?? (n?.t === 'list' && n.items.length === 4 ? namedRange(n.items[3]) : null);
  if (!n || n.t !== 'list') throw new PlotError('expecting [x(t), y(t), z(t)]');
  if (tr) {
    const T = rangeValues(tr.lo, tr.hi, ev);
    const num = opts.has('numpoints') ? Math.round(ev.number(opts.get('numpoints')!)) : 200;
    const ts = Array.from({ length: num + 1 }, (_, i) => T[0] + ((T[1] - T[0]) * i) / num);
    const cs = n.items.slice(0, 3).map((c) => ev.fn1(c, tr.v)(ts));
    p.lines = [{ xyz: ts.flatMap((_, i) => [cs[0][i], cs[1][i], cs[2][i]]), color: style.colors?.[0] ?? DEFAULT_COLORS[0], thickness: style.thickness, style: 'line' }];
  } else {
    p.lines = [{ xyz: points3(n, ev), color: style.colors?.[0] ?? DEFAULT_COLORS[0], thickness: style.thickness, style: style.style }];
  }
  applyFrame3D(p, opts, ev);
  return p;
}

function points3(n: Node, ev: Evaluator): number[] {
  if (n.t !== 'list' || !n.items.every((i) => i.t === 'list' && i.items.length === 3)) throw new PlotError('expecting a list of [x, y, z] points');
  return (n.items as Extract<Node, { t: 'list' }>[]).flatMap((i) => i.items.map((c) => ev.number(c)));
}

function buildPointplot3D(pos: Arg[], opts: Options, ev: Evaluator): Plot3D {
  const p = emptyPlot3D();
  p.axes = 'normal';
  const style = curveStyle(opts, ev, 'point');
  p.lines = [{ xyz: points3(pos[0].node!, ev), color: style.colors?.[0] ?? DEFAULT_COLORS[0], thickness: style.thickness, style: style.style }];
  applyFrame3D(p, opts, ev);
  return p;
}

// ---------------------------------------------------------------- display e animate

/** Ids dos gráficos (`calc_PLOT(n)`) dentro de um argumento, na ordem. */
function plotIds(n: Node | null): number[] {
  if (!n) return [];
  if (n.t === 'call' && n.f.t === 'name' && n.f.v === `${P}PLOT` && n.args[0]?.t === 'num') return [Number(n.args[0].v)];
  if (n.t === 'list' || n.t === 'set' || n.t === 'seq') return n.items.flatMap(plotIds);
  return [];
}

function merge2D(frames: Plot2D[]): Plot2D {
  const p = emptyPlot2D();
  for (const f of frames) {
    p.curves.push(...f.curves);
    p.texts.push(...f.texts);
    p.view.x ??= f.view.x;
    p.view.y ??= f.view.y;
    if (!p.labels[0] && !p.labels[1]) p.labels = f.labels;
    p.title ??= f.title;
    p.axes = p.axes === 'normal' ? f.axes : p.axes;
    p.constrained ||= f.constrained;
    p.gridlines ||= f.gridlines;
    p.log = { x: p.log.x || f.log.x, y: p.log.y || f.log.y };
  }
  return p;
}

function merge3D(frames: Plot3D[]): Plot3D {
  const p = { ...frames[0], surfaces: [] as Surface[], lines: [] as Plot3D['lines'] };
  for (const f of frames) {
    p.surfaces.push(...f.surfaces);
    p.lines.push(...f.lines);
    if (f.axes !== 'none') p.axes = f.axes;
    p.lightmodel ??= f.lightmodel;
    p.lights ??= f.lights;
    p.ambient ??= f.ambient;
  }
  return p;
}

function mergeFrames(frames: PlotFrame[]): PlotFrame {
  if (frames.length === 1) return frames[0];
  if (frames.every((f) => f.dim === 2)) return merge2D(frames as Plot2D[]);
  return merge3D(frames.filter((f): f is Plot3D => f.dim === 3));
}

function applyOptions(frame: PlotFrame, opts: Options, ev: Evaluator): PlotFrame {
  const copy = structuredClone(frame);
  if (copy.dim === 2) applyFrameOptions(copy, opts, ev);
  else applyFrame3D(copy, opts, ev);
  return copy;
}

function buildDisplay(pos: Arg[], opts: Options, ev: Evaluator, host: PlotHost): PlotData {
  const items = pos.flatMap((a) => plotIds(a.node)).map((id) => {
    const d = host.stored(id);
    if (!d) throw new PlotError('invalid plot structure');
    return d;
  });
  if (items.length === 0) throw new PlotError('expecting plot structures');
  if (opts.bool('insequence')) {
    return { frames: items.map((d) => applyOptions(mergeFrames(d.frames), opts, ev)), animated: true };
  }
  // animações combinadas com gráficos fixos: cada quadro leva os fixos junto
  const n = Math.max(...items.map((d) => d.frames.length));
  const frames = Array.from({ length: n }, (_, k) => applyOptions(mergeFrames(items.map((d) => d.frames[Math.min(k, d.frames.length - 1)])), opts, ev));
  return { frames, animated: items.some((d) => d.animated) };
}

function buildAnimate(pos: Arg[], opts: Options, ev: Evaluator, dim: 2 | 3): PlotData {
  const nFrames = opts.has('frames') ? Math.max(1, Math.round(ev.number(opts.get('frames')!))) : dim === 2 ? 16 : 8;
  // forma moderna: animate(plot, [f(x,t), x=a..b], t=c..d)
  const head = pos[0]?.node;
  if (head?.t === 'name' && pos[1]?.node?.t === 'list') {
    const tr = namedRange(pos[2]?.node);
    if (!tr) throw new PlotError('expecting a range t = a..b');
    const T = rangeValues(tr.lo, tr.hi, ev);
    const inner = pos[1].node.items;
    const frames = frameValues(T, nFrames).map((t) => {
      const values = new Map([[tr.v, t]]);
      const args = inner.map((n) => { const s = substitute(n, values); return { text: printNode(s), isString: s.t === 'str', node: s }; });
      return mergeFrames(buildKind(head.v, args, { insequence: false }, ev).frames);
    });
    return { frames: frames.map((f) => applyOptions(f, opts, ev)), animated: true };
  }
  // Maple 6: animate(f(x,t), x=a..b, t=c..d)  /  animate3d(f(x,y,t), x=.., y=.., t=..)
  const tr = namedRange(pos[dim === 2 ? 2 : 3]?.node);
  if (!tr) throw new PlotError('expecting a range for the animation parameter');
  const T = rangeValues(tr.lo, tr.hi, ev);
  const rest = pos.slice(0, dim === 2 ? 2 : 3);
  const frames = frameValues(T, nFrames).map((t) => {
    const values = new Map([[tr.v, t]]);
    const args = rest.map((a) => (a.node ? { text: a.text, isString: false, node: substitute(a.node, values) } : a));
    const pos2 = args;
    return dim === 2 ? buildPlot2D(pos2, opts, ev) : buildPlot3D(pos2, opts, ev);
  });
  // eixos fixos durante a animação: a janela é a união dos quadros
  return { frames, animated: true };
}

const frameValues = (T: Range, n: number) => Array.from({ length: n }, (_, k) => (n === 1 ? T[0] : T[0] + ((T[1] - T[0]) * k) / (n - 1)));

// ---------------------------------------------------------------- entrada

function buildKind(kind: string, args: Arg[], _ctx: { insequence: boolean }, ev: Evaluator, host?: PlotHost): PlotData {
  const { pos, opts } = split(args);
  const one = (f: PlotFrame): PlotData => ({ frames: [f], animated: false });
  switch (kind) {
    case 'plot': return one(buildPlot2D(pos, opts, ev));
    case 'polarplot': return one(buildPlot2D(pos, opts, ev, true));
    case 'logplot':
    case 'semilogplot':
    case 'loglogplot': {
      const p = buildPlot2D(pos, opts, ev);
      p.log = { x: kind !== 'logplot', y: kind !== 'semilogplot' };
      return one(p);
    }
    case 'pointplot': return one(buildPointplot(pos, opts, ev, false));
    case 'listplot': return one(buildPointplot(pos, opts, ev, true));
    case 'textplot': return one(buildTextplot(pos, opts, ev));
    case 'polygonplot': return one(buildPolygon(pos, opts, ev));
    case 'implicitplot': return one(buildImplicit(pos, opts, ev));
    case 'contourplot': return one(buildContour(pos, opts, ev));
    case 'densityplot': return one(buildDensity(pos, opts, ev));
    case 'complexplot': return one(buildComplexplot(pos, opts, ev));
    case 'arrow': return one(buildArrow(pos, opts, ev));
    case 'DEplot':
    case 'phaseportrait':
    case 'dfieldplot': return one(buildDEplot(pos, opts, ev, true));
    case 'fieldplot': return one(buildField(pos, opts, ev, false));
    case 'gradplot': return one(buildField(pos, opts, ev, true));
    case 'odeplot': return one(buildOdeplot(pos, opts, ev));
    case 'plot3d': return one(buildPlot3D(pos, opts, ev));
    case 'spacecurve': return one(buildSpacecurve(pos, opts, ev));
    case 'contourplot3d': return one(buildContourplot3D(pos, opts, ev));
    case 'tubeplot': return one(buildTubeplot(pos, opts, ev));
    case 'implicitplot3d': return one(buildImplicit3D(pos, opts, ev));
    case 'pointplot3d': return one(buildPointplot3D(pos, opts, ev));
    case 'display':
    case 'display3d':
      if (!host) throw new PlotError('display inside animate is not supported');
      return buildDisplay(pos, opts, ev, host);
    case 'animate': return buildAnimate(pos, opts, ev, 2);
    case 'animate3d': return buildAnimate(pos, opts, ev, 3);
    default: throw new PlotError(`${kind} is not supported yet`);
  }
}

export function buildPlot(kind: string, raw: readonly { text: string; isString: boolean }[], host: PlotHost): PlotData {
  const ev = new Evaluator(host);
  return compact(buildKind(kind, toArgs(raw), { insequence: false }, ev, host));
}

/** Arredonda para 6 algarismos: o gráfico vai para o .cws e pelo postMessage. */
function compact(d: PlotData): PlotData {
  const r = (v: number) => (Number.isFinite(v) ? Number(v.toPrecision(6)) : NaN);
  for (const f of d.frames) {
    if (f.dim === 2) for (const c of f.curves) c.xy = c.xy.map(r);
    else {
      for (const s of f.surfaces) s.xyz = s.xyz.map(r);
      for (const l of f.lines) l.xyz = l.xyz.map(r);
    }
  }
  return d;
}
