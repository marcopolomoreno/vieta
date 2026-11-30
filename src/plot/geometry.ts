/**
 * Geometria dos gráficos, sem Giac nem desenho: junta segmentos de curvas de nível e corta
 * superfícies em grade por planos z = c.
 */
import type { Surface } from './types';

/**
 * Junta segmentos soltos em polilinhas (para traços tracejados e leves). `segs` traz os dois
 * extremos de cada segmento em sequência (`dim` números por ponto); a resposta separa as linhas
 * com um ponto de NaN.
 */
export function joinSegments(segs: readonly number[], dim: 2 | 3): number[] {
  const size = 2 * dim;
  const count = Math.floor(segs.length / size);
  const point = (k: number, end: 0 | 1) => segs.slice(k * size + end * dim, k * size + (end + 1) * dim);
  // perto de zero os algarismos significativos não bastam: 1e-18 e 0 são o mesmo ponto
  let scale = 0;
  for (const v of segs) if (Math.abs(v) > scale) scale = Math.abs(v);
  const key = (p: number[]) => p.map((v) => (Math.abs(v) <= scale * 1e-12 ? 0 : v).toPrecision(9)).join(',');
  const ends = new Map<string, number[]>();
  const used = new Uint8Array(count);
  for (let k = 0; k < count; k++) {
    // um nível que passa exatamente por um vértice gera segmentos de comprimento zero
    if (key(point(k, 0)) === key(point(k, 1))) {
      used[k] = 1;
      continue;
    }
    for (const end of [0, 1] as const) {
      const id = key(point(k, end));
      const list = ends.get(id);
      if (list) list.push(k);
      else ends.set(id, [k]);
    }
  }
  const out: number[] = [];
  for (let k = 0; k < count; k++) {
    if (used[k]) continue;
    used[k] = 1;
    const ahead = [point(k, 1)];
    const behind = [point(k, 0)];
    for (const line of [ahead, behind]) {
      for (;;) {
        const tip = key(line[line.length - 1]);
        const next = ends.get(tip)?.find((m) => !used[m]);
        if (next === undefined) break;
        used[next] = 1;
        line.push(point(next, key(point(next, 0)) === tip ? 1 : 0));
      }
    }
    for (const p of [...behind.reverse(), ...ahead]) out.push(...p);
    for (let i = 0; i < dim; i++) out.push(NaN);
  }
  return out;
}

/** Curva em que a superfície em grade corta o plano z = `level` (linhas separadas por NaN). */
export function surfaceContour({ nu, nv, xyz }: Surface, level: number): number[] {
  const segs: number[] = [];
  const triangle = (corners: number[]) => {
    const v = corners.map((k) => xyz[3 * k + 2] - level);
    if (!corners.every((k) => [0, 1, 2].every((c) => Number.isFinite(xyz[3 * k + c])))) return;
    const cut: number[] = [];
    for (let e = 0; e < 3; e++) {
      let i = e, j = (e + 1) % 3;
      if ((v[i] < 0) === (v[j] < 0)) continue;
      // sempre do vértice de menor índice: o triângulo vizinho acha exatamente o mesmo ponto
      if (corners[i] > corners[j]) [i, j] = [j, i];
      const t = v[i] / (v[i] - v[j]);
      for (let c = 0; c < 3; c++) {
        const a = xyz[3 * corners[i] + c], b = xyz[3 * corners[j] + c];
        cut.push(c === 2 ? level : (1 - t) * a + t * b);
      }
    }
    if (cut.length === 6) segs.push(...cut);
  };
  // os mesmos dois triângulos por célula que o desenho usa
  for (let i = 0; i + 1 < nu; i++) {
    for (let j = 0; j + 1 < nv; j++) {
      const a = i * nv + j, b = (i + 1) * nv + j;
      triangle([a, b, b + 1]);
      triangle([a, b + 1, a + 1]);
    }
  }
  return joinSegments(segs, 3);
}
