import { beforeAll, describe, expect, it } from 'vitest';
import { Engine, type Output } from '../../src/kernel/engine';
import { thinTrajectory } from '../../src/plot/build';
import type { Plot2D } from '../../src/plot/types';
import { loadGiacNode } from '../helpers/giac-node';

describe('dsolve numérico além dos 1000 passos do odesolve do Giac', () => {
  let engine: Engine;
  beforeAll(async () => {
    engine = new Engine(await loadGiacNode());
  });
  const texts = (src: string) => engine.evaluate(`restart; ${src}`).map((o: Output) => ('text' in o ? o.text : o.kind));
  /** Valores numéricos de `[t = .., x(t) = .., ...]`. */
  const values = (text: string) => [...text.matchAll(/=(-?[\d.]+(?:e-?\d+)?)/g)].map((m) => Number(m[1]));
  const oscillator = 's := dsolve({diff(x(t),t,t)=-x(t), x(0)=1, D(x)(0)=0}, x(t), numeric):';

  it('um intervalo longo, em qualquer ordem e nos dois sentidos', () => {
    const out = texts(`${oscillator} s(20); s(100); s(50); s(-30);`);
    expect(out).toHaveLength(4);
    [20, 100, 50, -30].forEach((t, i) => {
      const [at, x, v] = values(out[i]);
      expect(at).toBe(t);
      expect(x).toBeCloseTo(Math.cos(t), 6);
      expect(v).toBeCloseTo(-Math.sin(t), 6);
    });
  });

  it('um sistema rígido (relaxação rápida) chega ao fim', () => {
    const [out] = texts('s := dsolve({diff(y(t),t)=-1000*(y(t)-cos(t)), y(0)=0}, y(t), numeric): s(10);');
    expect(values(out)[1]).toBeCloseTo(Math.cos(10) + Math.sin(10) / 1000, 5);
  });

  it('numa singularidade o erro diz até onde foi', () => {
    const out = texts('s := dsolve({diff(y(t),t)=y(t)^2, y(0)=1}, y(t), numeric): s(0.5); s(2);');
    expect(out[0]).toBe('[t=0.5,y(t)=2.0]');
    expect(out[1]).toMatch(/^Error, \(in dsolve\/numeric\) cannot evaluate the solution further right of 0\.999\d*, probably a singularity$/);
  });

  const curves = (src: string) => {
    const out = engine.evaluate(`restart; with(plots): with(DEtools): ${src}`).at(-1) as Extract<Output, { kind: 'plot' }>;
    return (out.plot.frames[0] as Plot2D).curves;
  };

  it('odeplot e plot desenham o intervalo todo', () => {
    for (const src of [`${oscillator} odeplot(s, [t, x(t)], 0..100);`, `${oscillator} plot('rhs(s(t)[2])', t=0..100);`]) {
      const { xy } = curves(src)[0];
      expect(xy.at(-2)).toBe(100);
      expect(xy.at(-1)).toBeCloseTo(Math.cos(100), 4);
    }
  });

  it('a curva do DEplot termina na singularidade', () => {
    const xy = curves('DEplot(diff(y(x),x)=y(x)^2, y(x), x=0..2, [[y(0)=1]], arrows=NONE);')[0].xy;
    expect(xy.at(-2)).toBeLessThan(1);
    expect(xy.at(-2)).toBeGreaterThan(0.999);
  });

  it('trajetórias com muitos passos são afinadas sem perder a forma', () => {
    const pts = Array.from({ length: 50001 }, (_, i): [number, number[]] => {
      const t = i / 5000;
      return [t, [1 - Math.exp(-1000 * t), 1]];
    });
    const out = thinTrajectory(pts);
    expect(out.length).toBeLessThan(3000);
    expect([out[0], out.at(-1)]).toEqual([pts[0], pts.at(-1)]);
    // o transitório rápido do começo continua desenhado
    expect(out.filter(([t]) => t < 0.002).length).toBeGreaterThan(8);
    expect(thinTrajectory(pts.slice(0, 100))).toHaveLength(100);
  });
});
