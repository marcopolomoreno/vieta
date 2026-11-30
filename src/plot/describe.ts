/**
 * Resumo de um gráfico em uma linha: usado nos testes de ouro e no relatório do corpus.
 * `plot2d[line #FF0000 (0,0)..(6.28,0)]`, `plot3d[surface 25x25 z=-1..1]`, `animation(16)[...]`.
 */
import type { PlotData, PlotFrame } from './types';

const r = (v: number) => {
  if (!Number.isFinite(v)) return 'NaN';
  if (Math.abs(v) < 1e-9) return '0';
  return String(Number(v.toPrecision(3)));
};

function finitePairs(xy: number[], step: number): number[][] {
  const out: number[][] = [];
  for (let i = 0; i + step - 1 < xy.length; i += step) {
    const p = xy.slice(i, i + step);
    if (p.every(Number.isFinite)) out.push(p);
  }
  return out;
}

function frame(f: PlotFrame): string {
  if (f.dim === 2) {
    const parts = f.curves.map((c) => {
      const pts = finitePairs(c.xy, 2);
      const ends = pts.length > 0 ? `(${pts[0].map(r).join(',')})..(${pts[pts.length - 1].map(r).join(',')})` : 'vazia';
      return `${c.style} ${c.color} ${ends}`;
    });
    for (const t of f.texts) parts.push(`text "${t.text}" (${r(t.x)},${r(t.y)})`);
    // densityplot e afins: centenas de células
    if (parts.length > 6) return `plot2d[${parts.slice(0, 2).join('; ')}; ... +${parts.length - 2}]`;
    return `plot2d[${parts.join('; ')}]`;
  }
  const parts = f.surfaces.map((s) => {
    const zs = finitePairs(s.xyz, 3).map((p) => p[2]);
    const kind = s.tri ? `mesh ${s.tri.length / 3} triângulos` : `surface ${s.nu}x${s.nv}`;
    return `${kind} z=${r(Math.min(...zs))}..${r(Math.max(...zs))}`;
  });
  for (const l of f.lines) {
    const pts = finitePairs(l.xyz, 3);
    parts.push(`${l.style} ${l.color} (${pts[0]?.map(r).join(',')})..(${pts[pts.length - 1]?.map(r).join(',')})`);
  }
  if (parts.length > 6) return `plot3d[${parts.slice(0, 2).join('; ')}; ... +${parts.length - 2}]`;
  return `plot3d[${parts.join('; ')}]`;
}

export function describePlot(p: PlotData): string {
  const first = frame(p.frames[0]);
  return p.animated ? `animation(${p.frames.length})${first}` : first;
}
