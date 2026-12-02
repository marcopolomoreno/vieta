/**
 * Amostragem de curvas 2D, em JavaScript puro (sem Giac nem DOM): roda no worker ao montar o
 * gráfico e, no zoom, na tela, a partir da `CurveSource` que a curva guarda.
 */
import { compile } from './compile';
import type { Curve, Range } from './types';

const MAX_DEPTH = 6;

/** Amostra f em [a, b]: n intervalos uniformes, refinados onde a curva entorta. */
export function sampleFn(f: (xs: number[]) => number[], a: number, b: number, n: number, adaptive: boolean, discont: boolean, logx = false): number[] {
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
export function sampleParam(fx: (ts: number[]) => number[], fy: (ts: number[]) => number[], a: number, b: number, n: number, adaptive: boolean): number[] {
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


/** Pontos por trecho ao reamostrar uma curva paramétrica no zoom (sem refino adaptativo). */
const PARAM_POINTS = 4000;

/**
 * Reamostra a curva para a janela `x` do zoom. Curvas `y = f(x)` recebem pontos novos só dentro
 * da janela (com uma folga nas bordas); paramétricas e polares usam mais pontos no intervalo
 * todo. Sem `source` (ou se a expressão não compila) a curva volta como estava.
 */
export function resampleCurve(c: Curve, x: Range): Curve {
  const s = c.source;
  if (!s) return c;
  if (s.kind === 'fn') {
    const f = compile(s.expr, [s.v]);
    const pad = (x[1] - x[0]) * 0.05;
    const lo = Math.max(s.range[0], x[0] - pad);
    const hi = Math.min(s.range[1], x[1] + pad);
    if (!f || !(hi > lo)) return c;
    return { ...c, xy: sampleFn((xs) => xs.map((v) => f(v)), lo, hi, Math.max(s.n, 200), s.adaptive, s.discont, s.logx) };
  }
  const fx = compile(s.x, [s.v]);
  const fy = compile(s.y, [s.v]);
  if (!fx || !fy) return c;
  return { ...c, xy: sampleParam((ts) => ts.map((t) => fx(t)), (ts) => ts.map((t) => fy(t)), s.range[0], s.range[1], PARAM_POINTS, false) };
}
