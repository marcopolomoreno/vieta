/**
 * Ponto de uma curva sob o ponteiro, para a leitura de coordenadas: o mais próximo, em
 * pixels, entre as linhas, os pontos soltos e os contornos de polígonos. Longe de tudo isso
 * não há leitura; as setas dos campos de direções e as células do densityplot não contam.
 */
import type { Curve, Range } from '../plot/types';

/** Conversão entre dados e pixels do gráfico desenhado. */
export interface Axes2D {
  px(x: number): number;
  py(y: number): number;
  x(px: number): number;
  y(py: number): number;
  /** Área de desenho, em pixels. */
  box: { left: number; top: number; width: number; height: number };
}

/** Ponto da área do gráfico, em pixels. */
export interface Pixel {
  x: number;
  y: number;
}

/** Retângulo menor que isto (em pixels, em x ou em y) é um clique, não um zoom. */
export const MIN_ZOOM_PX = 8;

/**
 * Janela de dados escolhida arrastando de `a` até `b` (pixels): o retângulo é recortado à área de
 * desenho. `null` se ficou pequeno demais (um clique) ou sem área.
 */
export function zoomWindow(axes: Axes2D, a: Pixel, b: Pixel): { x: Range; y: Range } | null {
  const { left, top, width, height } = axes.box;
  const cx = (v: number) => Math.min(left + width, Math.max(left, v));
  const cy = (v: number) => Math.min(top + height, Math.max(top, v));
  const [x0, x1] = [cx(a.x), cx(b.x)].sort((p, q) => p - q);
  const [y0, y1] = [cy(a.y), cy(b.y)].sort((p, q) => p - q);
  if (x1 - x0 < MIN_ZOOM_PX || y1 - y0 < MIN_ZOOM_PX) return null;
  // em y o pixel cresce para baixo: o lado de cima do retângulo é o maior valor
  return { x: [axes.x(x0), axes.x(x1)], y: [axes.y(y1), axes.y(y0)] };
}

/**
 * Quanto um evento de rolagem multiplica o zoom 3D. Com Ctrl (que é também como chega a pinça do
 * trackpad, em passos pequenos) o passo é limitado: um dente de roda de mouse manda 100 e, sem o
 * limite, dava 2,7× de uma vez.
 */
export function wheelZoom(deltaY: number, ctrl: boolean): number {
  const step = ctrl ? Math.max(-25, Math.min(25, deltaY)) * 0.01 : deltaY * 0.003;
  return Math.exp(-step);
}

export interface Hit {
  /** Coordenadas nos dados. */
  x: number;
  y: number;
  /** Posição em pixels, na curva. */
  px: number;
  py: number;
  color: string;
  /** Ponto amostrado (símbolo solto); numa linha o valor é interpolado entre duas amostras. */
  exact: boolean;
}

/**
 * Coordenada lida no meio de um trecho de linha: só as casas que a amostragem sustenta, cerca
 * de um milésimo do intervalo do eixo (3 algarismos na escala logarítmica).
 */
export function roundOnLine(v: number, range: readonly [number, number], log: boolean): number {
  if (log) return Number(v.toPrecision(3));
  const decimals = Math.ceil(-Math.log10(Math.abs(range[1] - range[0]) / 1000) - 1e-9);
  const r = Number(v.toFixed(Math.max(0, Math.min(20, decimals))));
  return r === 0 ? 0 : r; // sem -0
}

/** Distância em pixels até onde o ponteiro "pega" uma curva. */
const REACH = 8;

export function hitCurve(curves: readonly Curve[], px: number, py: number, axes: Axes2D): Hit | null {
  const { left, top, width, height } = axes.box;
  // 1 px de folga: curvas sobre a borda da área de desenho
  const inside = (X: number, Y: number) => X >= left - 1 && X <= left + width + 1 && Y >= top - 1 && Y <= top + height + 1;
  let best: Hit | null = null;
  let bestDistance = REACH;
  // empate: fica a curva desenhada por último, que está por cima
  const offer = (X: number, Y: number, color: string, at?: [number, number]) => {
    const d = Math.hypot(X - px, Y - py);
    if (d > bestDistance || !inside(X, Y)) return;
    bestDistance = d;
    best = { x: at ? at[0] : axes.x(X), y: at ? at[1] : axes.y(Y), px: X, py: Y, color, exact: at !== undefined };
  };

  for (const c of curves) {
    if ((c.style === 'polygon' && c.outline === false) || isArrowField(c)) continue;
    const { xy } = c;
    if (c.style === 'point') {
      for (let i = 0; i + 1 < xy.length; i += 2) offer(axes.px(xy[i]), axes.py(xy[i + 1]), c.color, [xy[i], xy[i + 1]]);
      continue;
    }
    const segment = (i: number, j: number) => {
      const ax = clamp(axes.px(xy[i])), ay = clamp(axes.py(xy[i + 1]));
      const bx = clamp(axes.px(xy[j])), by = clamp(axes.py(xy[j + 1]));
      // NaN (descontinuidade) não liga pontos
      if (!Number.isFinite(ax + ay + bx + by)) return;
      if (Math.max(ax, bx) < px - REACH || Math.min(ax, bx) > px + REACH) return;
      if (Math.max(ay, by) < py - REACH || Math.min(ay, by) > py + REACH) return;
      const dx = bx - ax, dy = by - ay;
      const length = dx * dx + dy * dy;
      const t = length === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / length));
      offer(ax + t * dx, ay + t * dy, c.color);
    };
    for (let i = 0; i + 3 < xy.length; i += 2) segment(i, i + 2);
    if (c.style === 'polygon' && xy.length >= 6) segment(xy.length - 2, 0);
  }
  return best;
}

const clamp = (v: number) => Math.max(-1e5, Math.min(1e5, v));

/**
 * Campo de setas (fieldplot, DEplot): muitos tracinhos soltos, de 2 pontos (haste) ou 3
 * (ponta). Reconhecido pelos dados, para valer também em gráficos já gravados no `.cws`.
 */
export function isArrowField(c: Curve): boolean {
  if (c.style !== 'line') return false;
  let pieces = 0;
  let points = 0;
  for (let i = 0; i + 1 < c.xy.length; i += 2) {
    if (Number.isFinite(c.xy[i]) && Number.isFinite(c.xy[i + 1])) {
      if (points === 0) pieces++;
      if (++points > 3) return false;
    } else points = 0;
  }
  return pieces >= 8;
}
