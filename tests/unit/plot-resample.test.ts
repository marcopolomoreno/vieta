import { beforeAll, describe, expect, it } from 'vitest';
import { Engine, type Output } from '../../src/kernel/engine';
import { serialize } from '../../src/formats/cws';
import { resampleCurve } from '../../src/plot/sample';
import type { Curve, Plot2D } from '../../src/plot/types';
import { group } from '../../src/worksheet/model';
import { loadGiacNode } from '../helpers/giac-node';

let engine: Engine;
beforeAll(async () => {
  engine = new Engine(await loadGiacNode());
});

const curves = (src: string): Curve[] => {
  const out = engine.evaluate(src).find((o): o is Extract<Output, { kind: 'plot' }> => o.kind === 'plot');
  return (out!.plot.frames[0] as Plot2D).curves;
};

describe('reamostragem de curvas no zoom', () => {
  it('plot de função guarda a fonte e reamostra só dentro da janela', () => {
    const [c] = curves('plot(sin(x), x=-10..10);');
    expect(c.source).toMatchObject({ kind: 'fn', v: 'x', range: [-10, 10] });
    const z = resampleCurve(c, [1, 1.01]);
    const xs = z.xy.filter((_, i) => i % 2 === 0);
    expect(xs.length).toBeGreaterThan(100);
    expect(Math.min(...xs)).toBeGreaterThan(0.99);
    expect(Math.max(...xs)).toBeLessThan(1.02);
    // os pontos novos continuam sobre a curva
    for (let i = 0; i < z.xy.length; i += 2) expect(z.xy[i + 1]).toBeCloseTo(Math.sin(z.xy[i]), 9);
  });

  it('a janela fora do intervalo do gráfico deixa a curva como estava', () => {
    const [c] = curves('plot(sin(x), x=0..1);');
    expect(resampleCurve(c, [5, 6])).toBe(c);
  });

  it('paramétrica e polar viram pontos densos no intervalo todo', () => {
    const [circle] = curves('plot([cos(t), sin(t), t=0..2*Pi]);');
    expect(circle.source).toMatchObject({ kind: 'param', v: 't' });
    const z = resampleCurve(circle, [0.9, 1]);
    expect(z.xy.length).toBeGreaterThan(circle.xy.length);
    for (let i = 0; i < z.xy.length; i += 2) expect(Math.hypot(z.xy[i], z.xy[i + 1])).toBeCloseTo(1, 9);
    const [polar] = curves('plot(1+cos(t), t=0..2*Pi, coords=polar);');
    expect(polar.source).toMatchObject({ kind: 'param' });
  });

  it('curva sem expressão (pointplot) não tem fonte', () => {
    const [c] = curves('plot([[0,0],[1,1],[2,0]]);');
    expect(c.source).toBeUndefined();
  });

  it('a fonte não vai para o arquivo .vws', () => {
    const g = group('plot(sin(x), x=0..1);', engine.evaluate('plot(sin(x), x=0..1);'));
    expect(serialize({ items: [g] })).not.toContain('"source"');
    expect(JSON.stringify(g.outputs)).toContain('"source"');
  });
});

describe('cor como função (hue por vértice)', () => {
  const surfaces = (src: string) => {
    const out = engine.evaluate(src).find((o): o is Extract<Output, { kind: 'plot' }> => o.kind === 'plot');
    return (out!.plot.frames[0] as import('../../src/plot/types').Plot3D).surfaces;
  };

  it('plot3d com color = f(x, y) guarda um matiz por vértice', () => {
    const [s] = surfaces('plot3d(x*y, x=0..1, y=0..1, grid=[3,3], color=x/2+y/2);');
    expect(s.hue).toHaveLength(9);
    expect(s.hue![0]).toBeCloseTo(0, 9);
    expect(s.hue![8]).toBeCloseTo(0, 9); // 1/2+1/2 = 1 dá a volta
    expect(s.hue![4]).toBeCloseTo(0.5, 9);
  });

  it('cor fixa, nome de cor e COLOR(HUE, ..) não viram função', () => {
    expect(surfaces('plot3d(x*y, x=0..1, y=0..1, grid=[3,3], color=red);')[0].hue).toBeUndefined();
    expect(surfaces('plot3d(x*y, x=0..1, y=0..1, grid=[3,3], color=COLOR(HUE, 0.3));')[0].hue).toBeUndefined();
  });

  it('tubeplot com color = f(t): um matiz por anel', () => {
    const [s] = surfaces('tubeplot([cos(t), sin(t), t], t=0..1, radius=0.1, numpoints=5, tubepoints=4, color=t);');
    expect(s.hue).toHaveLength(5 * 5);
    expect(s.hue![0]).toBeCloseTo(0, 9);
    expect(s.hue![24]).toBeCloseTo(0, 9);
    expect(s.hue![12]).toBeCloseTo(0.5, 9);
  });

  it('vai para o .vws e volta; formato estranho é descartado', async () => {
    const { parse, serialize } = await import('../../src/formats/cws');
    const src = 'plot3d(x*y, x=0..1, y=0..1, grid=[3,3], color=x);';
    const g = group(src, engine.evaluate(src));
    const text = serialize({ items: [g] });
    expect(text).toContain('"hue"');
    const back = parse(text);
    const plot = (back.items[0] as { outputs: Extract<Output, { kind: 'plot' }>[] }).outputs[0].plot.frames[0] as import('../../src/plot/types').Plot3D;
    expect(plot.surfaces[0].hue).toHaveLength(9);
    const bad = parse(text.replace(/"hue": \[[^\]]*\]/, '"hue": [1, 2]'));
    const badPlot = (bad.items[0] as { outputs: Extract<Output, { kind: 'plot' }>[] }).outputs[0].plot.frames[0] as import('../../src/plot/types').Plot3D;
    expect(badPlot.surfaces[0].hue).toBeUndefined();
  });
});
