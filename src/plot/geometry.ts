/**
 * Geometria dos gráficos, sem Giac nem desenho: junta segmentos de curvas de nível, corta
 * superfícies por planos z = c, monta tubos em volta de curvas e acha superfícies f = 0.
 */
import type { Surface } from './types';

export type Vec3 = [number, number, number];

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

/** Curva em que a superfície corta o plano z = `level` (linhas separadas por NaN). */
export function surfaceContour({ nu, nv, xyz, tri }: Surface, level: number): number[] {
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
  if (tri) for (let k = 0; k + 2 < tri.length; k += 3) triangle(tri.slice(k, k + 3));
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

const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const mix = (a: Vec3, s: number, b: Vec3, t: number): Vec3 => [s * a[0] + t * b[0], s * a[1] + t * b[1], s * a[2] + t * b[2]];

function unit(a: Vec3): Vec3 | null {
  const n = Math.hypot(...a);
  return n > 1e-12 && Number.isFinite(n) ? [a[0] / n, a[1] / n, a[2] / n] : null;
}

/** A parte de `n` perpendicular a `t`; sem ela, a do eixo menos alinhado com `t`. */
function perpendicular(t: Vec3, n?: Vec3): Vec3 {
  const kept = n && unit(mix(n, 1, t, -dot(n, t)));
  if (kept) return kept;
  const k = [0, 1, 2].reduce((best, i) => (Math.abs(t[i]) < Math.abs(t[best]) ? i : best), 0);
  const axis: Vec3 = [k === 0 ? 1 : 0, k === 1 ? 1 : 0, k === 2 ? 1 : 0];
  return unit(mix(axis, 1, t, -t[k]))!;
}

/**
 * Tubo em volta de uma curva: um anel de `sides` lados e raio `radii[i]` em cada ponto. O
 * referencial é carregado de um ponto ao seguinte sem girar em torno da curva (não torce como
 * o de Frenet); numa curva fechada a sobra de rotação é distribuída para as pontas coincidirem.
 */
export function tubeSurface(points: readonly Vec3[], tangents: readonly Vec3[], radii: readonly number[], sides: number): Surface {
  const ts: Vec3[] = [];
  const ns: Vec3[] = [];
  let t: Vec3 = [1, 0, 0];
  let n: Vec3 | undefined;
  for (const d of tangents) {
    t = unit(d) ?? t;
    n = perpendicular(t, n);
    ts.push(t);
    ns.push(n);
  }
  const last = points.length - 1;
  let twist = 0;
  if (last > 1) {
    const reach = Math.max(1e-12, ...points.map((p) => Math.hypot(...mix(p, 1, points[0], -1))).filter(Number.isFinite));
    const closed = Math.hypot(...mix(points[last], 1, points[0], -1)) < 1e-6 * reach && dot(ts[last], ts[0]) > 0.999;
    if (closed) twist = Math.atan2(dot(cross(ns[last], ns[0]), ts[0]), dot(ns[last], ns[0]));
  }
  const xyz: number[] = [];
  points.forEach((p, i) => {
    const turn = last > 0 ? (twist * i) / last : 0;
    const side = cross(ts[i], ns[i]);
    for (let j = 0; j <= sides; j++) {
      const a = turn + (2 * Math.PI * (j % sides)) / sides;
      const offset = mix(ns[i], Math.cos(a), side, Math.sin(a));
      xyz.push(...mix(p, 1, offset, radii[i]));
    }
  });
  return { nu: points.length, nv: sides + 1, xyz };
}

export interface Mesh {
  /** x, y, z de cada vértice. */
  xyz: number[];
  /** Triângulos, orientados para o lado em que f cresce. */
  tri: number[];
  /** Arestas sobre as faces das células: as linhas da malha que se desenham. */
  edges: number[];
}

/** Os seis tetraedros de um cubo em volta da diagonal 0–7 (os cantos são numerados por bits x, y, z). */
const TETRAHEDRA = [[0, 1, 3, 7], [0, 3, 2, 7], [0, 2, 6, 7], [0, 6, 4, 7], [0, 4, 5, 7], [0, 5, 1, 7]];

/** As faces do cubo em que está um canto: um bit para cada uma das seis. */
const faces = (corner: number) => [0, 1, 2].reduce((mask, axis) => mask | (1 << (2 * axis + ((corner >> axis) & 1))), 0);

/**
 * Superfície f = 0 a partir dos valores de f numa grade (o índice anda primeiro em x, depois em
 * y, depois em z). Cada célula é cortada em tetraedros, que não têm casos ambíguos; os vértices
 * são partilhados entre vizinhos, para o sombreamento ficar liso.
 */
export function isosurface(values: ArrayLike<number>, xs: readonly number[], ys: readonly number[], zs: readonly number[]): Mesh {
  const nx = xs.length, ny = ys.length, nz = zs.length;
  const total = nx * ny * nz;
  const mesh: Mesh = { xyz: [], tri: [], edges: [] };
  const index = new Map<number, number>();
  const drawn = new Set<string>();
  const place = (g: number): Vec3 => [xs[g % nx], ys[Math.floor(g / nx) % ny], zs[Math.floor(g / (nx * ny))]];
  const cell = new Array<number>(8);
  /** Vértice onde f se anula entre os cantos a e b da célula, e as faces em que ele está. */
  const cut = (a: number, b: number) => {
    // sempre do menor índice da grade: a célula vizinha acha exatamente o mesmo ponto
    if (cell[a] > cell[b]) [a, b] = [b, a];
    const va = values[cell[a]];
    let t = va / (va - values[cell[b]]);
    if (t < 1e-9) t = 0;
    else if (t > 1 - 1e-9) t = 1;
    const mask = t === 0 ? faces(a) : t === 1 ? faces(b) : faces(a) & faces(b);
    const key = t === 0 ? cell[a] * total + cell[a] : t === 1 ? cell[b] * total + cell[b] : cell[a] * total + cell[b];
    let at = index.get(key);
    if (at === undefined) {
      at = mesh.xyz.length / 3;
      const p = place(cell[a]), q = place(cell[b]);
      for (let c = 0; c < 3; c++) mesh.xyz.push((1 - t) * p[c] + t * q[c]);
      index.set(key, at);
    }
    return { at, mask };
  };
  const point = (i: number): Vec3 => [mesh.xyz[3 * i], mesh.xyz[3 * i + 1], mesh.xyz[3 * i + 2]];
  const middle = (corners: number[]) => {
    const ps = corners.map((c) => place(cell[c]));
    return [0, 1, 2].map((d) => ps.reduce((sum, p) => sum + p[d], 0) / ps.length) as Vec3;
  };
  const triangle = (vs: { at: number; mask: number }[], uphill: Vec3) => {
    let [a, b, c] = vs;
    if (a.at === b.at || b.at === c.at || a.at === c.at) return;
    const p = point(a.at);
    if (dot(cross(mix(point(b.at), 1, p, -1), mix(point(c.at), 1, p, -1)), uphill) < 0) [b, c] = [c, b];
    mesh.tri.push(a.at, b.at, c.at);
    for (const [u, v] of [[a, b], [b, c], [c, a]]) {
      if ((u.mask & v.mask) === 0) continue;
      const key = u.at < v.at ? `${u.at},${v.at}` : `${v.at},${u.at}`;
      if (drawn.has(key)) continue;
      drawn.add(key);
      mesh.edges.push(u.at, v.at);
    }
  };
  for (let k = 0; k + 1 < nz; k++) {
    for (let j = 0; j + 1 < ny; j++) {
      for (let i = 0; i + 1 < nx; i++) {
        for (let c = 0; c < 8; c++) cell[c] = i + (c & 1) + nx * (j + ((c >> 1) & 1) + ny * (k + ((c >> 2) & 1)));
        for (const tet of TETRAHEDRA) {
          if (!tet.every((c) => Number.isFinite(values[cell[c]]))) continue;
          const below = tet.filter((c) => values[cell[c]] < 0);
          const above = tet.filter((c) => !(values[cell[c]] < 0));
          if (below.length === 0 || above.length === 0) continue;
          const uphill = mix(middle(above), 1, middle(below), -1);
          if (below.length === 2) {
            const [p, q, r, s] = [cut(below[0], above[0]), cut(below[0], above[1]), cut(below[1], above[1]), cut(below[1], above[0])];
            triangle([p, q, r], uphill);
            triangle([p, r, s], uphill);
          } else {
            const [alone, others] = below.length === 1 ? [below[0], above] : [above[0], below];
            triangle(others.map((c) => cut(alone, c)), uphill);
          }
        }
      }
    }
  }
  return mesh;
}
