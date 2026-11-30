import { beforeAll, describe, expect, it } from 'vitest';
import { Engine, type Output } from '../../src/kernel/engine';
import { SHADINGS, lightsOf, shade } from '../../src/plot/shading';
import type { Plot3D } from '../../src/plot/types';
import { loadGiacNode } from '../helpers/giac-node';

describe('cores e luzes das superfícies', () => {
  it('cada shading dá uma cor entre 0 e 1, que segue a coordenada certa', () => {
    for (const s of SHADINGS) for (const v of shade(s, 1.5, -1, 0.5)) expect(v >= 0 && v <= 1).toBe(true);
    expect(shade('xyz', 0.2, 0.4, 0.6)).toEqual([0.2, 0.4, 0.6]);
    expect(shade('zgrayscale', 1, 0, 0.25)).toEqual([0.25, 0.25, 0.25]);
    expect(shade('zhue', 0, 0, 1)).toEqual([1, 0, 0]);
    expect(shade('none', 0, 0, 0)).toEqual([1, 1, 1]);
    expect(shade('xy', 0.3, 0.7, 0)).toEqual(shade('xy', 0.3, 0.7, 1));
    expect(shade('z', 0, 1, 0.5)).toEqual(shade('z', 1, 0, 0.5));
  });

  it('sem pedido, a luz padrão; lightmodel=none, sem sombra; light e ambientlight somam-se ao modelo', () => {
    expect(lightsOf({})).toBeNull();
    expect(lightsOf({ lightmodel: 'none' })).toBe('flat');
    const set = lightsOf({ lightmodel: 'light1', lights: [[0, 0, 1, 1, 1]], ambient: [0, 0, 0] });
    expect(set).toMatchObject({ ambient: [0, 0, 0] });
    expect((set as { lights: unknown[] }).lights).toHaveLength(4);
    expect(lightsOf({ lights: [[45, 45, 1, 0, 0]] })).toEqual({ ambient: [0.3, 0.3, 0.3], lights: [[45, 45, 1, 0, 0]] });
  });
});

describe('opções de luz no Giac real', () => {
  let engine: Engine;
  beforeAll(async () => {
    engine = new Engine(await loadGiacNode());
  });
  const frame = (src: string) => (engine.evaluate(`restart; with(plots): ${src}`).at(-1) as Extract<Output, { kind: 'plot' }>).plot.frames[0] as Plot3D;

  it('chegam ao gráfico', () => {
    const f = frame('plot3d(x*y, x=0..1, y=0..1, shading=XYZ, lightmodel=light2, light=[45, 30, 1, 0.5, 0], ambientlight=[0.1, 0.2, 0.3]);');
    expect(f.surfaces[0].shading).toBe('xyz');
    expect(f.lightmodel).toBe('light2');
    expect(f.lights).toEqual([[45, 30, 1, 0.5, 0]]);
    expect(f.ambient).toEqual([0.1, 0.2, 0.3]);
    expect(frame('plot3d(x*y, x=0..1, y=0..1);')).not.toHaveProperty('lightmodel');
  });

  it('no display valem para todas as superfícies, sem mexer no gráfico original', () => {
    const f = frame('p := plot3d(x, x=0..1, y=0..1, light=[0,0,1,1,1]): q := display(p, plot3d(y, x=0..1, y=0..1), shading=zhue, light=[90,0,1,0,0]): display(q);');
    expect(f.surfaces.map((s) => s.shading)).toEqual(['zhue', 'zhue']);
    expect(f.lights).toHaveLength(2);
    expect(frame('p := plot3d(x, x=0..1, y=0..1): display(p, lightmodel=light3): display(p);')).not.toHaveProperty('lightmodel');
  });
});
