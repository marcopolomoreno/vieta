import { beforeAll, describe, expect, it } from 'vitest';
import { Engine, type Output } from '../../src/kernel/engine';
import { type Vec3, joinSegments, surfaceContour, tubeSurface } from '../../src/plot/geometry';
import type { Plot3D, Surface } from '../../src/plot/types';
import { loadGiacNode } from '../helpers/giac-node';

/** Pontos finitos de uma lista plana x, y, z. */
function points(xyz: number[]): Vec3[] {
  const out: Vec3[] = [];
  for (let i = 0; i + 2 < xyz.length; i += 3) if (Number.isFinite(xyz[i])) out.push([xyz[i], xyz[i + 1], xyz[i + 2]]);
  return out;
}

function gridSurface(n: number, f: (x: number, y: number) => number): Surface {
  const xyz: number[] = [];
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    const x = -1 + (2 * i) / (n - 1), y = -1 + (2 * j) / (n - 1);
    xyz.push(x, y, f(x, y));
  }
  return { nu: n, nv: n, xyz };
}

describe('segmentos', () => {
  it('juntam-se em linhas, em qualquer ordem e sentido', () => {
    expect(joinSegments([1, 0, 2, 0, 0, 0, 1, 0, 5, 5, 6, 5], 2)).toEqual([0, 0, 1, 0, 2, 0, NaN, NaN, 5, 5, 6, 5, NaN, NaN]);
  });

  it('restos de arredondamento perto de zero não separam as linhas; segmento nulo some', () => {
    expect(joinSegments([-1, 0, 0, 1e-18, 0, -2e-19, 1, 0, 1, 0, 1, 0], 2)).toEqual([-1, 0, 0, 1e-18, 1, 0, NaN, NaN]);
  });
});

describe('curvas de nível sobre uma superfície', () => {
  it('um círculo no paraboloide, fechado e na altura do nível', () => {
    const line = surfaceContour(gridSurface(41, (x, y) => x * x + y * y), 0.5);
    const ps = points(line);
    expect(line.filter(Number.isNaN)).toHaveLength(3); // uma linha só
    for (const [x, y, z] of ps) {
      expect(z).toBe(0.5);
      expect(Math.hypot(x, y)).toBeCloseTo(Math.SQRT1_2, 2);
    }
    ps[0].forEach((v, c) => expect(ps[ps.length - 1][c]).toBeCloseTo(v, 8));
  });

  it('buracos (NaN) ficam de fora e um nível fora da faixa não dá nada', () => {
    expect(surfaceContour(gridSurface(9, () => NaN), 0)).toEqual([]);
    expect(surfaceContour(gridSurface(9, (x) => x), 3)).toEqual([]);
  });
});

describe('tubo', () => {
  const circle = (n: number) => Array.from({ length: n }, (_, i): Vec3 => {
    const t = (2 * Math.PI * i) / (n - 1);
    return [2 * Math.cos(t), 2 * Math.sin(t), 0.3 * Math.sin(3 * t)];
  });
  const slope = (n: number) => Array.from({ length: n }, (_, i): Vec3 => {
    const t = (2 * Math.PI * i) / (n - 1);
    return [-2 * Math.sin(t), 2 * Math.cos(t), 0.9 * Math.cos(3 * t)];
  });

  it('cada anel fica à distância do raio e perpendicular à curva', () => {
    const path = circle(30), tangents = slope(30);
    const s = tubeSurface(path, tangents, path.map(() => 0.25), 8);
    expect([s.nu, s.nv]).toEqual([30, 9]);
    points(s.xyz).forEach((p, k) => {
      const i = Math.floor(k / 9);
      const d = p.map((v, c) => v - path[i][c]);
      expect(Math.hypot(...d)).toBeCloseTo(0.25, 10);
      expect(d.reduce((sum, v, c) => sum + v * tangents[i][c], 0)).toBeCloseTo(0, 10);
    });
  });

  it('numa curva fechada as duas pontas coincidem vértice a vértice', () => {
    const path = circle(60);
    const ps = points(tubeSurface(path, slope(60), path.map(() => 0.2), 6).xyz);
    for (let j = 0; j < 7; j++) ps[j].forEach((v, c) => expect(ps[59 * 7 + j][c]).toBeCloseTo(v, 8));
  });

  it('um trecho parado (tangente nula) usa a direção anterior', () => {
    const s = tubeSurface([[0, 0, 0], [0, 0, 1], [0, 0, 1]], [[0, 0, 1], [0, 0, 1], [0, 0, 0]], [1, 1, 1], 4);
    expect(points(s.xyz)).toHaveLength(15);
  });
});

describe('estilos de contorno e tubos no Giac real', () => {
  let engine: Engine;
  beforeAll(async () => {
    engine = new Engine(await loadGiacNode());
  });
  const frame = (src: string) => {
    const out = engine.evaluate(`restart; with(plots): ${src}`).at(-1) as Extract<Output, { kind: 'plot' }>;
    return out.plot.frames[0] as Plot3D;
  };

  it('plot3d com style=contour ou patchcontour ganha as curvas', () => {
    const only = frame('plot3d(x^2+y^2, x=-1..1, y=-1..1, style=contour);');
    expect(only.style).toBe('contour');
    expect(only.lines).toHaveLength(10);
    expect(new Set(only.lines.map((l) => l.color)).size).toBe(10);
    const both = frame('plot3d(x*y, x=-1..1, y=-1..1, style=patchcontour, contours=[0, 0.5]);');
    expect(both.lines.map((l) => l.color)).toEqual(['#000000', '#000000']);
    expect(both.surfaces).toHaveLength(1);
  });

  it('display pode trocar o estilo depois', () => {
    expect(frame('p := plot3d(x+y, x=0..1, y=0..1): display(p, style=patchcontour, contours=3);').lines).toHaveLength(3);
  });

  it('contourplot3d junta-se a uma superfície no display', () => {
    const f = frame('display(plot3d(0, x=0..1, y=0..1), contourplot3d(x+y, x=0..1, y=0..1, contours=4));');
    expect([f.style, f.surfaces.length, f.lines.length]).toEqual(['patch', 1, 4]);
  });

  it('tubeplot com raio variável e cor por curva', () => {
    const f = frame('tubeplot([0, 0, t], t=0..1, radius=t, numpoints=5, tubepoints=6, color=red);');
    expect(f.surfaces[0].color).toBe('#FF0000');
    const last = points(f.surfaces[0].xyz).at(-1)!;
    expect(Math.hypot(last[0], last[1])).toBeCloseTo(1, 5);
    expect(frame('tubeplot({[t, 0, 0], [0, t, 0]}, t=0..1, color=[red, blue]);').surfaces.map((s) => s.color)).toHaveLength(2);
  });
});
