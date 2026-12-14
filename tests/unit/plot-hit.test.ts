import { beforeAll, describe, expect, it } from 'vitest';
import { Engine } from '../../src/kernel/engine';
import type { Curve, Plot2D } from '../../src/plot/types';
import { type Axes2D, hitCurve, isArrowField, roundOnLine, wheelZoom, zoomWindow } from '../../src/render/plot-hit';
import { loadGiacNode } from '../helpers/giac-node';

/** Área de 100 × 100 px mostrando x e y de 0 a 10 (y para cima). */
const axes: Axes2D = {
  px: (x) => x * 10,
  py: (y) => 100 - y * 10,
  x: (px) => px / 10,
  y: (py) => (100 - py) / 10,
  box: { left: 0, top: 0, width: 100, height: 100 },
};

const curve = (xy: number[], extra: Partial<Curve> = {}): Curve => ({
  style: 'line',
  xy,
  color: '#FF0000',
  thickness: 0,
  linestyle: 'solid',
  symbol: 'diamond',
  symbolsize: 10,
  ...extra,
});

describe('hitCurve', () => {
  const diagonal = curve([0, 0, 10, 10]);

  it('perto da curva dá o ponto dela; longe, nada', () => {
    // 4 px ao lado da diagonal, no meio
    const hit = hitCurve([diagonal], 53, 53, axes)!;
    expect(hit).toMatchObject({ px: 50, py: 50, color: '#FF0000' });
    expect([hit.x, hit.y]).toEqual([5, 5]);
    expect(hitCurve([diagonal], 70, 70, axes)).toBeNull();
  });

  it('entre duas curvas, a mais próxima', () => {
    const blue = curve([0, 4, 10, 4], { color: '#0000FF' });
    expect(hitCurve([diagonal, blue], 50, 58, axes)).toMatchObject({ x: 5, y: 4, color: '#0000FF' });
    expect(hitCurve([diagonal, blue], 50, 51, axes)).toMatchObject({ color: '#FF0000' });
  });

  it('não liga os dois lados de uma descontinuidade nem sai da área de desenho', () => {
    expect(hitCurve([curve([0, 5, 2, 5, NaN, NaN, 8, 5, 10, 5])], 50, 50, axes)).toBeNull();
    expect(hitCurve([curve([5, 5, 5, 20])], 50, -5, axes)).toBeNull();
    expect(hitCurve([curve([5, 5, 5, 20])], 52, 3, axes)).toMatchObject({ x: 5 });
  });

  it('numa linha, só as casas que a amostragem sustenta', () => {
    expect(hitCurve([diagonal], 50, 50, axes)!.exact).toBe(false);
    expect(roundOnLine(1.624731, [-5, 5], false)).toBe(1.62);
    expect(roundOnLine(0.997621, [-1, 2.5], false)).toBe(0.998);
    expect(roundOnLine(-3e-17, [-5, 5], false)).toBe(0);
    expect(Object.is(roundOnLine(-0.001, [-5, 5], false), 0)).toBe(true);
    expect(roundOnLine(48213.7, [0, 1e5], false)).toBe(48214);
    expect(roundOnLine(0.000123456, [1e-6, 1], true)).toBe(0.000123);
  });

  it('em pontos soltos só vale o próprio ponto, com o valor exato', () => {
    const points = curve([1, 1, 9.123, 9], { style: 'point' });
    expect(hitCurve([points], 93, 12, axes)).toMatchObject({ x: 9.123, y: 9, exact: true });
    expect(hitCurve([points], 50, 50, axes)).toBeNull();
  });

  it('polígono: o contorno, com o lado que o fecha; as células do densityplot, não', () => {
    const triangle = curve([1, 1, 9, 1, 9, 9], { style: 'polygon' });
    expect(hitCurve([triangle], 52, 47, axes)).not.toBeNull();
    expect(hitCurve([{ ...triangle, outline: false }], 52, 47, axes)).toBeNull();
  });
});

describe('campos de setas', () => {
  let engine: Engine;
  beforeAll(async () => {
    engine = new Engine(await loadGiacNode());
  });
  const curves = (src: string): Curve[] => {
    const out = engine.evaluate(`restart; with(plots): with(DEtools): ${src}`).find((o) => o.kind === 'plot');
    if (out?.kind !== 'plot') throw new Error(`sem gráfico: ${src}`);
    return (out.plot.frames[0] as Plot2D).curves;
  };

  it('não contam: fieldplot, gradplot e o campo do DEplot', () => {
    for (const src of ['fieldplot([y, -x], x=-1..1, y=-1..1);', 'gradplot(x*y, x=-1..1, y=-1..1, arrows=line);'])
      expect(curves(src).map(isArrowField)).toEqual([true]);
    expect(curves('DEplot(diff(y(t),t)=-y(t), y(t), t=0..4, y=-2..2, [[y(0)=1]]);').map(isArrowField)).toEqual([true, false]);
  });

  it('curvas de funções, implícitas, de nível e com assíntotas contam', () => {
    for (const src of [
      'plot([sin(x), 1/x], x=-5..5);',
      'implicitplot(x^2+y^2=1, x=-2..2, y=-2..2);',
      'contourplot(x*y, x=-2..2, y=-2..2);',
    ])
      expect(curves(src).some(isArrowField)).toBe(false);
  });
});

describe('zoomWindow', () => {
  it('converte o retângulo arrastado na janela de dados, em qualquer sentido do arrasto', () => {
    // pixels (20,30) a (60,70): x de 2 a 6, y de 3 a 7 (o pixel y cresce para baixo)
    const win = { x: [2, 6], y: [3, 7] };
    expect(zoomWindow(axes, { x: 20, y: 30 }, { x: 60, y: 70 })).toEqual(win);
    expect(zoomWindow(axes, { x: 60, y: 70 }, { x: 20, y: 30 })).toEqual(win);
    expect(zoomWindow(axes, { x: 60, y: 30 }, { x: 20, y: 70 })).toEqual(win);
  });
  it('o retângulo que passa da área de desenho é recortado nela', () => {
    expect(zoomWindow(axes, { x: -50, y: 50 }, { x: 50, y: 500 })).toEqual({ x: [0, 5], y: [0, 5] });
  });
  it('um clique ou um retângulo fino demais não dá zoom', () => {
    expect(zoomWindow(axes, { x: 40, y: 40 }, { x: 41, y: 41 })).toBeNull();
    expect(zoomWindow(axes, { x: 10, y: 10 }, { x: 90, y: 14 })).toBeNull();
    expect(zoomWindow(axes, { x: 10, y: 10 }, { x: 14, y: 90 })).toBeNull();
  });
  it('na escala logarítmica a janela sai em valores dos dados', () => {
    // x de 1 a 1000 ao longo de 100 px: cada 100/3 px é uma década
    const log: Axes2D = { ...axes, x: (px) => 10 ** ((px / 100) * 3), y: axes.y };
    const win = zoomWindow(log, { x: 100 / 3, y: 0 }, { x: 200 / 3, y: 100 })!;
    expect(win.x[0]).toBeCloseTo(10, 6);
    expect(win.x[1]).toBeCloseTo(100, 6);
  });
});

describe('zoom pela rolagem', () => {
  it('a pinça (passos pequenos) passa inteira; um dente de roda com Ctrl é limitado', () => {
    expect(wheelZoom(-10, true)).toBeCloseTo(Math.exp(0.1), 9);
    expect(wheelZoom(-100, true)).toBeCloseTo(Math.exp(0.25), 9);
    expect(wheelZoom(100, true)).toBeCloseTo(Math.exp(-0.25), 9);
    expect(wheelZoom(-100, false)).toBeCloseTo(Math.exp(0.3), 9);
  });
});
