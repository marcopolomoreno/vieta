/**
 * Desenho de gráficos 2D em Canvas, no estilo dos gráficos clássicos de worksheet: fundo
 * branco, eixos cruzando na origem, marcas e números pequenos, curva vermelha por padrão.
 * Animações ganham botões de tocar/pausar e um controle de quadro.
 */
import { isContextClick } from '../keys';
import { type Axes2D, type Hit, hitCurve, roundOnLine, zoomWindow } from './plot-hit';
import { attachPlotMenu } from './plot-menu';
import { type PlotSize, addResizeHandle, sizeCanvas } from './plot-resize';
import { resampleCurve } from '../plot/sample';
import type { Curve, Plot2D, PlotData, Range } from '../plot/types';

/** Tamanho inicial de um gráfico 2D. */
export const DEFAULT_SIZE_2D: PlotSize = { w: 440, h: 320 };
const FONT = '11px "Helvetica Neue", Helvetica, Arial, sans-serif';
const TITLE_FONT = '13px "Helvetica Neue", Helvetica, Arial, sans-serif';

interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface Scale {
  x: Range;
  y: Range;
  box: Box;
  logx: boolean;
  logy: boolean;
}

export function renderPlot2D(host: HTMLElement, data: PlotData, size: PlotSize = { ...DEFAULT_SIZE_2D }, resized?: () => void): void {
  const frames = data.frames as Plot2D[];
  const wrap = document.createElement('div');
  wrap.className = 'plot plot2d';
  const canvas = document.createElement('canvas');
  sizeCanvas(canvas, size);
  const coords = document.createElement('div');
  coords.className = 'plot-coords';
  // bolinha sobre o ponto da curva que está sendo lido
  const marker = document.createElement('div');
  marker.className = 'plot-marker';
  marker.hidden = true;
  // retângulo do zoom, enquanto se arrasta
  const band = document.createElement('div');
  band.className = 'plot-zoombox';
  band.hidden = true;
  const restore = document.createElement('button');
  restore.type = 'button';
  restore.className = 'plot-zoom-reset';
  restore.textContent = 'Restaurar';
  restore.title = 'Voltar à janela original (ou dê um duplo clique no gráfico)';
  restore.hidden = true;
  wrap.append(canvas, coords, marker, band, restore);
  host.append(wrap);

  // a janela fica fixa durante a animação: união dos quadros; o zoom a troca por um recorte
  const bounds = frameBounds(frames);
  let zoom: Bounds | null = null;
  // quadros desenhados: os originais, ou com as curvas reamostradas na janela do zoom
  let shown = frames;
  // escala 1:1 escolhida no menu; `null` segue o `scaling` do próprio gráfico
  let equal: boolean | null = null;
  const isEqual = () => equal ?? frames[0].constrained;
  const logged = frames.some((f) => f.log.x || f.log.y);
  const ctx = canvas.getContext('2d')!;
  let current = 0;
  let scale: Scale | null = null;
  /** Mostra as coordenadas do ponto de uma curva; `null` apaga a leitura. */
  const readout = (hit: Hit | null) => {
    marker.hidden = !hit;
    coords.textContent = '';
    if (!hit || !scale) return;
    const value = (v: number, r: Range, log: boolean) => fmtCoord(hit.exact ? v : roundOnLine(v, r, log));
    coords.textContent = `${value(hit.x, scale.x, scale.logx)}, ${value(hit.y, scale.y, scale.logy)}`;
    marker.style.left = `${hit.px}px`;
    marker.style.top = `${hit.py}px`;
    marker.style.borderColor = hit.color;
  };
  const draw = (k: number) => {
    current = k;
    readout(null);
    ctx.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
    scale = drawFrame(ctx, equal === null ? shown[k] : { ...shown[k], constrained: equal }, zoom ?? bounds, size);
  };
  draw(0);
  addResizeHandle(wrap, canvas, size, () => draw(current), resized);
  const setZoom = (z: Bounds | null) => {
    zoom = z;
    shown = z ? frames.map((f) => ({ ...f, curves: f.curves.map((c) => resampleCurve(c, z.x)) })) : frames;
    restore.hidden = !z;
    draw(current);
  };
  attachPlotMenu(canvas, {
    enabled: () => zoom !== null,
    restore: () => setZoom(null),
    equal: { available: () => !logged, checked: isEqual, toggle: () => { equal = !isEqual(); draw(current); } },
  });
  restore.addEventListener('click', (e) => {
    e.stopPropagation();
    setZoom(null);
  });
  canvas.addEventListener('dblclick', () => zoom && setZoom(null));

  // arrastar na área do gráfico escolhe o retângulo do zoom
  let drag: { id: number; x: number; y: number } | null = null;
  const at = (e: PointerEvent) => {
    const r = canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const inside = (p: { x: number; y: number }, b: Box) => p.x >= b.left && p.x <= b.left + b.width && p.y >= b.top && p.y <= b.top + b.height;
  canvas.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || isContextClick(e) || !scale) return;
    const p = at(e);
    if (!inside(p, scale.box)) return;
    e.preventDefault();
    drag = { id: e.pointerId, ...p };
    try { canvas.setPointerCapture(e.pointerId); } catch { /* ponteiro sem captura possível: o arrasto segue sobre o canvas */ }
    readout(null);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!scale) return;
    const p = at(e);
    if (!drag) {
      readout(hitCurve(shown[current].curves, p.x, p.y, axesOf(scale)));
      return;
    }
    // o retângulo não sai da área de desenho
    const { left, top, width, height } = scale.box;
    const cx = (v: number) => Math.min(left + width, Math.max(left, v));
    const cy = (v: number) => Math.min(top + height, Math.max(top, v));
    const [x0, x1] = [cx(drag.x), cx(p.x)].sort((a, b) => a - b);
    const [y0, y1] = [cy(drag.y), cy(p.y)].sort((a, b) => a - b);
    band.hidden = false;
    Object.assign(band.style, { left: `${x0}px`, top: `${y0}px`, width: `${x1 - x0}px`, height: `${y1 - y0}px` });
  });
  const endDrag = (e: PointerEvent, apply: boolean) => {
    if (!drag || drag.id !== e.pointerId) return;
    const from = drag;
    drag = null;
    band.hidden = true;
    if (!apply || !scale) return;
    const win = zoomWindow(axesOf(scale), from, at(e));
    if (win) setZoom(win);
  };
  canvas.addEventListener('pointerup', (e) => endDrag(e, true));
  canvas.addEventListener('pointercancel', (e) => endDrag(e, false));
  canvas.addEventListener('mouseleave', () => readout(null));

  if (data.animated && frames.length > 1) addAnimationControls(wrap, frames.length, draw, () => current);
}

/** Controles de animação: tocar/pausar e um deslizador de quadros. */
export function addAnimationControls(wrap: HTMLElement, n: number, draw: (k: number) => void, current: () => number): void {
  const bar = document.createElement('div');
  bar.className = 'plot-anim';
  const play = document.createElement('button');
  play.type = 'button';
  play.textContent = '▶';
  play.title = 'Tocar/pausar';
  const slider = document.createElement('input');
  slider.type = 'range';
  slider.min = '0';
  slider.max = String(n - 1);
  slider.value = '0';
  const label = document.createElement('span');
  label.textContent = `1/${n}`;
  bar.append(play, slider, label);
  wrap.append(bar);
  let timer: number | null = null;
  const show = (k: number) => {
    draw(k);
    slider.value = String(k);
    label.textContent = `${k + 1}/${n}`;
  };
  const stop = () => {
    if (timer !== null) clearInterval(timer);
    timer = null;
    play.textContent = '▶';
  };
  play.addEventListener('click', () => {
    if (timer !== null) return stop();
    play.textContent = '❚❚';
    timer = window.setInterval(() => {
      if (!wrap.isConnected) return stop();
      show((current() + 1) % n);
    }, 100);
  });
  slider.addEventListener('input', () => {
    stop();
    show(Number(slider.value));
  });
}

// ---------------------------------------------------------------- escala

interface Bounds {
  x: Range;
  y: Range;
}

function frameBounds(frames: Plot2D[]): Bounds {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  const logx = frames.some((f) => f.log.x), logy = frames.some((f) => f.log.y);
  for (const f of frames) {
    const fixedX = f.view.x, fixedY = f.view.y;
    for (const c of f.curves) {
      for (let i = 0; i + 1 < c.xy.length; i += 2) {
        const x = c.xy[i], y = c.xy[i + 1];
        if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
        if (logx && x <= 0) continue;
        if (logy && y <= 0) continue;
        // com a janela de x fixa, o y se ajusta só ao que aparece
        if (fixedX && (x < Math.min(...fixedX) || x > Math.max(...fixedX))) continue;
        if (!fixedX) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); }
        if (!fixedY) { y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
      }
    }
    for (const t of f.texts) {
      if (!fixedX) { x0 = Math.min(x0, t.x); x1 = Math.max(x1, t.x); }
      if (!fixedY) { y0 = Math.min(y0, t.y); y1 = Math.max(y1, t.y); }
    }
    if (fixedX) { x0 = Math.min(x0, ...fixedX); x1 = Math.max(x1, ...fixedX); }
    if (fixedY) { y0 = Math.min(y0, ...fixedY); y1 = Math.max(y1, ...fixedY); }
  }
  const fix = (a: number, b: number, log: boolean): Range => {
    if (!Number.isFinite(a) || !Number.isFinite(b)) return log ? [1, 10] : [-1, 1];
    if (a === b) return log ? [a / 10, a * 10] : a === 0 ? [-1, 1] : [a - Math.abs(a) * 0.1, b + Math.abs(b) * 0.1];
    return [a, b];
  };
  return { x: fix(x0, x1, logx), y: fix(y0, y1, logy) };
}

const tr = (v: number, log: boolean) => (log ? Math.log10(v) : v);

function mapper(s: Scale) {
  const [x0, x1] = s.x.map((v) => tr(v, s.logx));
  const [y0, y1] = s.y.map((v) => tr(v, s.logy));
  const { left, top, width, height } = s.box;
  return {
    px: (x: number) => left + ((tr(x, s.logx) - x0) / (x1 - x0)) * width,
    py: (y: number) => top + height - ((tr(y, s.logy) - y0) / (y1 - y0)) * height,
  };
}

function axesOf(s: Scale): Axes2D {
  const { left, top, width, height } = s.box;
  return {
    ...mapper(s),
    x: (px) => unmap(s.x, (px - left) / width, s.logx),
    y: (py) => unmap(s.y, 1 - (py - top) / height, s.logy),
    box: s.box,
  };
}

function unmap(r: Range, f: number, log: boolean): number {
  if (log) return 10 ** (Math.log10(r[0]) + f * (Math.log10(r[1]) - Math.log10(r[0])));
  return r[0] + f * (r[1] - r[0]);
}

const fmtCoord = (v: number) => (Math.abs(v) >= 1e5 || (Math.abs(v) < 1e-3 && v !== 0) ? v.toExponential(3) : String(Number(v.toPrecision(5))));

/** Marcas "redondas" (1, 2, 5 × 10^k), umas 5 a 8 no intervalo. */
export function niceTicks(a: number, b: number, target = 6): number[] {
  const span = b - a;
  if (!(span > 0)) return [a];
  const raw = span / target;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * mag).find((s) => span / s <= target + 1) ?? 10 * mag;
  const out: number[] = [];
  for (let v = Math.ceil(a / step - 1e-9) * step; v <= b + step * 1e-9; v += step) out.push(Math.abs(v) < step * 1e-9 ? 0 : v);
  return out;
}

function logTicks(a: number, b: number): number[] {
  const out: number[] = [];
  for (let k = Math.ceil(Math.log10(a) - 1e-9); k <= Math.floor(Math.log10(b) + 1e-9); k++) out.push(10 ** k);
  return out.length >= 2 ? out : niceTicks(a, b);
}

/** Número de marca: sem zeros sobrando (0.5, 1000., 1e-05 em notação científica). */
export function tickLabel(v: number, step: number): string {
  if (v === 0) return '0';
  const a = Math.abs(v);
  if (a >= 1e6 || a < 1e-4) {
    const [m, e] = v.toExponential(2).split('e');
    return `${String(Number(m))}e${Number(e)}`;
  }
  const digits = Math.max(0, -Math.floor(Math.log10(step) + 1e-9) + (/^2\.5|^25/.test(String(step / 10 ** Math.floor(Math.log10(step)))) ? 1 : 0));
  return v.toFixed(Math.min(digits, 10)).replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '');
}

// ---------------------------------------------------------------- quadro

function drawFrame(ctx: CanvasRenderingContext2D, f: Plot2D, bounds: Bounds, size: PlotSize): Scale {
  const { w: WIDTH, h: HEIGHT } = size;
  ctx.clearRect(0, 0, WIDTH, HEIGHT);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  ctx.font = FONT;
  const hasLegend = f.curves.some((c) => c.legend);
  const top = f.title ? 30 : 14;
  const bottom = (f.axes === 'boxed' || f.axes === 'frame' ? 30 : 22) + (hasLegend ? 22 : 0);
  const left = f.axes === 'boxed' || f.axes === 'frame' ? 52 : 40;
  const box: Box = { left, top, width: WIDTH - left - 18, height: HEIGHT - top - bottom };
  let { x, y } = bounds;
  if (f.constrained && !f.log.x && !f.log.y) {
    // mesma unidade nos dois eixos: alarga o eixo que sobra
    const ux = (x[1] - x[0]) / box.width, uy = (y[1] - y[0]) / box.height;
    if (ux > uy) { const c = (y[0] + y[1]) / 2, h = (ux * box.height) / 2; y = [c - h, c + h]; }
    else { const c = (x[0] + x[1]) / 2, h = (uy * box.width) / 2; x = [c - h, c + h]; }
  }
  const s: Scale = { x, y, box, logx: f.log.x, logy: f.log.y };
  const m = mapper(s);

  if (f.title) {
    ctx.font = TITLE_FONT;
    ctx.fillStyle = '#000';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(f.title, box.left + box.width / 2, 8);
    ctx.font = FONT;
  }

  const xt = f.log.x ? logTicks(x[0], x[1]) : niceTicks(x[0], x[1], Math.max(3, Math.round(box.width / 55)));
  const yt = f.log.y ? logTicks(y[0], y[1]) : niceTicks(y[0], y[1], Math.max(3, Math.round(box.height / 45)));
  if (f.gridlines) drawGrid(ctx, s, xt, yt);
  // polígonos preenchidos (densityplot) tapariam os eixos: aí os eixos vêm por cima
  const filled = f.curves.some((c) => c.style === 'polygon');
  if (!filled) drawAxes(ctx, f, s, xt, yt);

  ctx.save();
  ctx.beginPath();
  ctx.rect(box.left - 1, box.top - 1, box.width + 2, box.height + 2);
  ctx.clip();
  for (const c of f.curves) drawCurve(ctx, c, m.px, m.py);
  ctx.restore();
  if (filled) drawAxes(ctx, f, s, xt, yt);

  for (const t of f.texts) {
    ctx.fillStyle = t.color;
    ctx.textAlign = t.align;
    ctx.textBaseline = t.valign === 'above' ? 'bottom' : t.valign === 'below' ? 'top' : 'middle';
    ctx.fillText(t.text, m.px(t.x), m.py(t.y));
  }
  if (hasLegend) drawLegend(ctx, f.curves, box, HEIGHT);
  return s;
}

function drawGrid(ctx: CanvasRenderingContext2D, s: Scale, xt: number[], yt: number[]): void {
  const m = mapper(s);
  const { box } = s;
  ctx.strokeStyle = '#d8d8d8';
  ctx.lineWidth = 1;
  ctx.setLineDash([]);
  ctx.beginPath();
  for (const v of xt) { const p = Math.round(m.px(v)) + 0.5; ctx.moveTo(p, box.top); ctx.lineTo(p, box.top + box.height); }
  for (const v of yt) { const p = Math.round(m.py(v)) + 0.5; ctx.moveTo(box.left, p); ctx.lineTo(box.left + box.width, p); }
  ctx.stroke();
}

function drawAxes(ctx: CanvasRenderingContext2D, f: Plot2D, s: Scale, xt: number[], yt: number[]): void {
  if (f.axes === 'none') return;
  const m = mapper(s);
  const { box } = s;
  const step = (t: number[]) => (t.length > 1 ? Math.abs(t[1] - t[0]) : 1);
  ctx.strokeStyle = '#000';
  ctx.fillStyle = '#000';
  ctx.lineWidth = 1;
  ctx.setLineDash([]);
  const edge = f.axes === 'boxed' || f.axes === 'frame';
  // eixos "normal": cruzam na origem se ela estiver na janela, senão na borda
  const zeroX = !f.log.x && s.x[0] <= 0 && s.x[1] >= 0 ? 0 : f.log.x ? s.x[0] : s.x[0];
  const zeroY = !f.log.y && s.y[0] <= 0 && s.y[1] >= 0 ? 0 : s.y[0];
  const ax = edge ? box.top + box.height : Math.round(m.py(zeroY)) + 0.5; // altura do eixo x
  const ay = edge ? box.left : Math.round(m.px(zeroX)) + 0.5; // posição do eixo y
  ctx.beginPath();
  if (f.axes === 'boxed') ctx.rect(box.left + 0.5, box.top + 0.5, box.width, box.height);
  else {
    ctx.moveTo(box.left, ax); ctx.lineTo(box.left + box.width, ax);
    ctx.moveTo(ay, box.top); ctx.lineTo(ay, box.top + box.height);
  }
  ctx.stroke();

  ctx.beginPath();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  for (const v of xt) {
    const p = Math.round(m.px(v)) + 0.5;
    if (p < box.left - 0.5 || p > box.left + box.width + 0.5) continue;
    ctx.moveTo(p, ax); ctx.lineTo(p, ax + 4);
    if (!edge && Math.abs(p - ay) < 2 && v === 0 && Math.abs(zeroY) < 1e-300) continue; // 0 na origem: só no eixo y
    ctx.fillText(tickLabel(v, step(xt)), p, ax + 6);
  }
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  for (const v of yt) {
    const p = Math.round(m.py(v)) + 0.5;
    if (p < box.top - 0.5 || p > box.top + box.height + 0.5) continue;
    ctx.moveTo(ay, p); ctx.lineTo(ay - 4, p);
    if (!edge && v === 0 && Math.abs(p - ax) < 2 && zeroX === 0) continue;
    ctx.fillText(tickLabel(v, step(yt)), ay - 6, p);
  }
  ctx.stroke();

  // rótulos: x à direita do eixo, y no alto
  const [lx, ly] = f.labels;
  if (lx) {
    ctx.textAlign = 'right';
    ctx.textBaseline = edge ? 'top' : 'bottom';
    ctx.fillText(lx, box.left + box.width, edge ? ax + 18 : ax - 3);
  }
  if (ly) {
    ctx.textAlign = edge ? 'left' : 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(ly, edge ? 4 : ay + 5, edge ? 2 : box.top);
  }
}

const DASHES: Record<Curve['linestyle'], number[]> = { solid: [], dot: [1.5, 3], dash: [7, 4], dashdot: [7, 3, 1.5, 3] };

function drawCurve(ctx: CanvasRenderingContext2D, c: Curve, px: (x: number) => number, py: (y: number) => number): void {
  const xy = c.xy;
  ctx.strokeStyle = c.color;
  ctx.fillStyle = c.color;
  const width = 1 + c.thickness;
  ctx.lineWidth = width;
  ctx.lineJoin = 'round';
  ctx.lineCap = c.linestyle === 'dot' ? 'round' : 'butt';
  if (c.style === 'point') {
    for (let i = 0; i + 1 < xy.length; i += 2) {
      if (!Number.isFinite(xy[i]) || !Number.isFinite(xy[i + 1])) continue;
      drawSymbol(ctx, c.symbol, px(xy[i]), py(xy[i + 1]), Math.max(3, c.symbolsize / 2.5), c.color);
    }
    return;
  }
  if (c.filled) fillUnder(ctx, xy, px, py);
  ctx.setLineDash(DASHES[c.linestyle].map((d) => d * Math.max(1, width * 0.8)));
  ctx.beginPath();
  let pen = false;
  for (let i = 0; i + 1 < xy.length; i += 2) {
    const x = xy[i], y = xy[i + 1];
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      pen = false;
      continue;
    }
    // valores enormes (assíntotas) estouram o canvas: limita a uma faixa folgada
    const X = clampPx(px(x)), Y = clampPx(py(y));
    if (pen) ctx.lineTo(X, Y);
    else ctx.moveTo(X, Y);
    pen = true;
  }
  if (c.style === 'polygon') {
    ctx.closePath();
    if (c.outline === false) {
      ctx.fill();
      ctx.setLineDash([]);
      // a borda da mesma cor tapa as frestas de antialiasing entre células vizinhas
      ctx.lineWidth = 0.6;
      ctx.stroke();
      return;
    }
    ctx.globalAlpha = 0.85;
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.strokeStyle = '#000';
    ctx.lineWidth = 1;
  }
  ctx.stroke();
  ctx.setLineDash([]);
}

/** filled=true: cada trecho contínuo vira um polígono fechado no eixo y = 0. */
function fillUnder(ctx: CanvasRenderingContext2D, xy: number[], px: (x: number) => number, py: (y: number) => number): void {
  const y0 = clampPx(py(0));
  ctx.beginPath();
  let start: number | null = null;
  let lastX = 0;
  const close = () => {
    if (start !== null) { ctx.lineTo(lastX, y0); ctx.lineTo(start, y0); ctx.closePath(); }
    start = null;
  };
  for (let i = 0; i + 1 < xy.length; i += 2) {
    if (!Number.isFinite(xy[i]) || !Number.isFinite(xy[i + 1])) { close(); continue; }
    const X = clampPx(px(xy[i])), Y = clampPx(py(xy[i + 1]));
    if (start === null) { start = X; ctx.moveTo(X, y0); }
    ctx.lineTo(X, Y);
    lastX = X;
  }
  close();
  ctx.fill();
}

const clampPx = (v: number) => Math.max(-1e5, Math.min(1e5, v));

function drawSymbol(ctx: CanvasRenderingContext2D, sym: Curve['symbol'], x: number, y: number, r: number, color: string): void {
  ctx.setLineDash([]);
  ctx.lineWidth = 1;
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.beginPath();
  switch (sym) {
    case 'point': ctx.fillRect(x - 1, y - 1, 2.5, 2.5); return;
    case 'box': case 'solidbox': ctx.rect(x - r, y - r, 2 * r, 2 * r); break;
    case 'circle': case 'solidcircle': ctx.arc(x, y, r, 0, 2 * Math.PI); break;
    case 'cross': ctx.moveTo(x - r, y); ctx.lineTo(x + r, y); ctx.moveTo(x, y - r); ctx.lineTo(x, y + r); break;
    case 'asterisk':
      ctx.moveTo(x - r, y); ctx.lineTo(x + r, y); ctx.moveTo(x, y - r); ctx.lineTo(x, y + r);
      ctx.moveTo(x - r * 0.7, y - r * 0.7); ctx.lineTo(x + r * 0.7, y + r * 0.7); ctx.moveTo(x - r * 0.7, y + r * 0.7); ctx.lineTo(x + r * 0.7, y - r * 0.7);
      break;
    default: ctx.moveTo(x, y - r); ctx.lineTo(x + r, y); ctx.lineTo(x, y + r); ctx.lineTo(x - r, y); ctx.closePath();
  }
  if (sym.startsWith('solid')) ctx.fill();
  ctx.stroke();
}

function drawLegend(ctx: CanvasRenderingContext2D, curves: Curve[], box: Box, height: number): void {
  const items = curves.filter((c) => c.legend);
  ctx.font = FONT;
  const widths = items.map((c) => 30 + ctx.measureText(c.legend!).width + 14);
  let x = box.left + (box.width - widths.reduce((a, b) => a + b, 0)) / 2;
  const y = height - 12;
  items.forEach((c, k) => {
    ctx.strokeStyle = c.color;
    ctx.lineWidth = 1 + c.thickness;
    ctx.setLineDash(DASHES[c.linestyle]);
    ctx.beginPath();
    ctx.moveTo(x, y); ctx.lineTo(x + 24, y);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#000';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(c.legend!, x + 30, y);
    x += widths[k];
  });
}
