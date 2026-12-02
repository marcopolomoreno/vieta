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
