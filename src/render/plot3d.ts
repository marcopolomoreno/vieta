/**
 * Gráficos 3D com three.js, carregado só quando aparece o primeiro gráfico 3D (`outputs.ts`
 * faz `import()` deste módulo). Um único WebGLRenderer, fora da página, desenha todos os
 * gráficos: cada um tem o seu canvas 2D e recebe uma cópia da imagem. Assim a worksheet pode
 * ter dezenas de gráficos 3D sem esbarrar no limite de contextos WebGL do WebKit.
 *
 * Orientação como no Maple: [theta, phi] em graus; theta gira em torno do eixo z, phi é o
 * ângulo a partir do eixo z. Arrastar com o mouse muda a orientação.
 */
import * as THREE from 'three';
import { attachPlotMenu } from './plot-menu';
import { DEFAULT_SIZE_3D, type PlotSize, addResizeHandle, sizeCanvas } from './plot-resize';
import { wheelZoom } from './plot-hit';
import { type LightSet, hue, lightsOf, shade } from '../plot/shading';
import type { Plot3D, PlotData, Range, Surface } from '../plot/types';
import { addAnimationControls, niceTicks, tickLabel } from './plot2d';

/** Aproximação máxima da câmera. */
const MAX_ZOOM = 40;
const FONT = '11px "Helvetica Neue", Helvetica, Arial, sans-serif';

let shared: THREE.WebGLRenderer | null = null;

function renderer(): THREE.WebGLRenderer {
  if (!shared) {
    shared = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    shared.setPixelRatio(devicePixelRatio);
    shared.setClearColor(0xffffff, 1);
  }
  return shared;
}

interface Box3 {
  x: Range;
  y: Range;
  z: Range;
}

export function renderPlot3D(host: HTMLElement, data: PlotData, size: PlotSize = { ...DEFAULT_SIZE_3D }, resized?: () => void): void {
  const frames = data.frames.filter((f): f is Plot3D => f.dim === 3);
  if (frames.length === 0) return;
  const wrap = document.createElement('div');
  wrap.className = 'plot plot3d';
  const canvas = document.createElement('canvas');
  sizeCanvas(canvas, size);
  const info = document.createElement('div');
  info.className = 'plot-coords';
  wrap.append(canvas, info);
  host.append(wrap);

  const box = dataBox(frames);
  let orientation: [number, number] = [...frames[0].orientation];
  // 1 = o gráfico inteiro na janela; o zoom só aproxima a câmera (não vai para o arquivo)
  let zoom = 1;
  let current = 0;
  const ctx = canvas.getContext('2d')!;
  const draw = (k: number) => {
    current = k;
    drawFrame(ctx, frames[k], box, orientation, size, zoom);
  };
  draw(0);
  addResizeHandle(wrap, canvas, size, () => draw(current), resized);
  const zoomText = () => (zoom > 1 ? `zoom ${zoom.toFixed(1)}×` : '');
  const setZoom = (z: number) => {
    zoom = Math.min(MAX_ZOOM, Math.max(1, z));
    info.textContent = zoomText();
    draw(current);
  };
  attachPlotMenu(canvas, { enabled: () => zoom !== 1, restore: () => setZoom(1) });
  // Ctrl/⌘/⌥ + rolagem (a pinça do trackpad chega como rolagem com Ctrl no Chromium)
  canvas.addEventListener('wheel', (e) => {
    if (!(e.ctrlKey || e.metaKey || e.altKey)) return;
    e.preventDefault();
    setZoom(zoom * wheelZoom(e.deltaY, e.ctrlKey));
  }, { passive: false });
  // pinça no WebKit (Safari, o app): eventos de gesto, `scale` acumulado desde o começo
  let pinch = 1;
  canvas.addEventListener('gesturestart', (e) => { e.preventDefault(); pinch = zoom; });
  canvas.addEventListener('gesturechange', (e) => { e.preventDefault(); setZoom(pinch * (e as Event & { scale: number }).scale); });
  canvas.addEventListener('dblclick', () => zoom !== 1 && setZoom(1));

  let drag: { x: number; y: number; o: [number, number] } | null = null;
  canvas.addEventListener('pointerdown', (e) => {
    drag = { x: e.clientX, y: e.clientY, o: [...orientation] };
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const theta = drag.o[0] - (e.clientX - drag.x) * 0.6;
    const phi = Math.max(0.5, Math.min(179.5, drag.o[1] - (e.clientY - drag.y) * 0.6));
    orientation = [((theta % 360) + 360) % 360, phi];
    info.textContent = `θ = ${Math.round(orientation[0])}  φ = ${Math.round(orientation[1])}`;
    draw(current);
  });
  const end = () => {
    drag = null;
    info.textContent = zoomText();
  };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);

  if (data.animated && frames.length > 1) addAnimationControls(wrap, frames.length, draw, () => current);
}

// ---------------------------------------------------------------- dados

function dataBox(frames: Plot3D[]): Box3 {
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  const add = (xyz: number[]) => {
    for (let i = 0; i + 2 < xyz.length; i += 3) {
      for (let k = 0; k < 3; k++) {
        const v = xyz[i + k];
        if (!Number.isFinite(v)) continue;
        if (v < lo[k]) lo[k] = v;
        if (v > hi[k]) hi[k] = v;
      }
    }
  };
  for (const f of frames) {
    for (const s of f.surfaces) add(s.xyz);
    for (const l of f.lines) add(l.xyz);
  }
  const v = frames[0].view;
  const r = (k: number, fixed?: Range): Range => {
    if (fixed) return fixed;
    if (!Number.isFinite(lo[k])) return [-1, 1];
    if (lo[k] === hi[k]) return [lo[k] - 1, hi[k] + 1];
    return [lo[k], hi[k]];
  };
  return { x: r(0, v.x), y: r(1, v.y), z: r(2, v.z) };
}

/** Escala para a cena: cubo [-1, 1]³ (ou proporção real com scaling=constrained). */
function normalizer(b: Box3, constrained: boolean) {
  const spans = [b.x, b.y, b.z].map((r) => r[1] - r[0]);
  const max = Math.max(...spans);
  const sc = spans.map((s) => (constrained ? 2 / max : 2 / s));
  const mid = [b.x, b.y, b.z].map((r) => (r[0] + r[1]) / 2);
  return (x: number, y: number, z: number): [number, number, number] => [(x - mid[0]) * sc[0], (y - mid[1]) * sc[1], (z - mid[2]) * sc[2]];
}


// ---------------------------------------------------------------- cena

type Lights = LightSet | 'flat' | null;

function surfaceObjects(s: Surface, f: Plot3D, norm: ReturnType<typeof normalizer>, box: Box3, lights: Lights): THREE.Object3D[] {
  const { nu, nv, xyz } = s;
  const count = s.tri ? xyz.length / 3 : nu * nv;
  const pos = new Float32Array(count * 3);
  const col = new Float32Array(count * 3);
  const c = new THREE.Color();
  const fixed = s.color ? new THREE.Color(s.color) : null;
  // com luzes e sem shading nem color, a superfície branca mostra a cor das luzes
  const shading = s.shading ?? (lights && lights !== 'flat' ? 'none' : 'zhue');
  const within = (v: number, r: Range) => (v - r[0]) / (r[1] - r[0] || 1);
  const ok = new Uint8Array(count);
  for (let k = 0; k < count; k++) {
    const x = xyz[3 * k], y = xyz[3 * k + 1], z = xyz[3 * k + 2];
    ok[k] = Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z) ? 1 : 0;
    const p = ok[k] ? norm(x, y, z) : [0, 0, 0];
    pos.set(p, 3 * k);
    const h = s.hue?.[k];
    const color = fixed ?? (h !== undefined && Number.isFinite(h) ? c.setRGB(...hue(h)) : c.setRGB(...shade(shading, within(x, box.x), within(y, box.y), within(z, box.z))));
    col.set([color.r, color.g, color.b], 3 * k);
  }
  const objects: THREE.Object3D[] = [];
  const style = f.style;
  if (style === 'patch' || style === 'patchnogrid' || style === 'hidden' || style === 'patchcontour') {
    // malha solta (implicitplot3d) ou os dois triângulos de cada célula da grade
    const idx: number[] = s.tri ? [...s.tri] : [];
    for (let i = 0; i + 1 < nu; i++) for (let j = 0; j + 1 < nv; j++) {
      const a = i * nv + j, b = (i + 1) * nv + j, cc = (i + 1) * nv + j + 1, d = i * nv + j + 1;
      if (ok[a] && ok[b] && ok[cc]) idx.push(a, b, cc);
      if (ok[a] && ok[cc] && ok[d]) idx.push(a, cc, d);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    const hidden = style === 'hidden';
    const common = { side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 };
    const m = hidden
      ? new THREE.MeshBasicMaterial({ color: 0xffffff, ...common })
      : lights === 'flat'
        ? new THREE.MeshBasicMaterial({ vertexColors: true, ...common })
        : new THREE.MeshLambertMaterial({ vertexColors: true, ...common });
    objects.push(new THREE.Mesh(g, m));
  }
  if (style === 'patch' || style === 'wireframe' || style === 'hidden') {
    const seg: number[] = [];
    const segCol: number[] = [];
    const black = style !== 'wireframe';
    const push = (a: number, b: number) => {
      if (!ok[a] || !ok[b]) return;
      seg.push(pos[3 * a], pos[3 * a + 1], pos[3 * a + 2], pos[3 * b], pos[3 * b + 1], pos[3 * b + 2]);
      if (black) segCol.push(0, 0, 0, 0, 0, 0);
      else segCol.push(col[3 * a], col[3 * a + 1], col[3 * a + 2], col[3 * b], col[3 * b + 1], col[3 * b + 2]);
    };
    const edges = s.edges ?? [];
    for (let k = 0; k + 1 < edges.length; k += 2) push(edges[k], edges[k + 1]);
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
      if (i + 1 < nu) push(i * nv + j, (i + 1) * nv + j);
      if (j + 1 < nv) push(i * nv + j, i * nv + j + 1);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(seg, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(segCol, 3));
    objects.push(new THREE.LineSegments(g, new THREE.LineBasicMaterial({ vertexColors: true })));
  }
  if (style === 'point') {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    objects.push(new THREE.Points(g, new THREE.PointsMaterial({ size: 3, sizeAttenuation: false, vertexColors: true })));
  }
  return objects;
}

/** Pontos soltos ou linha; um ponto não finito (NaN) interrompe a linha. */
function lineObject(xyz: number[], color: string, style: 'line' | 'point', norm: ReturnType<typeof normalizer>): THREE.Object3D {
  const pts: number[] = [];
  let previous: number[] | null = null;
  for (let i = 0; i + 2 < xyz.length; i += 3) {
    const finite = [xyz[i], xyz[i + 1], xyz[i + 2]].every(Number.isFinite);
    const p = finite ? norm(xyz[i], xyz[i + 1], xyz[i + 2]) : null;
    if (p && style === 'point') pts.push(...p);
    else if (p && previous) pts.push(...previous, ...p);
    previous = p;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  if (style === 'point') return new THREE.Points(g, new THREE.PointsMaterial({ size: 5, sizeAttenuation: false, color }));
  return new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color }));
}

function camera(orientation: [number, number], aspect: number, zoom: number): THREE.OrthographicCamera {
  const [theta, phi] = orientation.map((d) => (d * Math.PI) / 180);
  const h = 2.25 / zoom;
  const cam = new THREE.OrthographicCamera(-h * aspect, h * aspect, h, -h, 0.1, 100);
  const dir = new THREE.Vector3(Math.cos(theta) * Math.sin(phi), Math.sin(theta) * Math.sin(phi), Math.cos(phi));
  cam.position.copy(dir.multiplyScalar(10));
  cam.up.set(0, 0, 1);
  if (Math.abs(Math.sin(phi)) < 1e-3) cam.up.set(-Math.cos(theta), -Math.sin(theta), 0);
  cam.lookAt(0, 0, 0);
  cam.updateMatrixWorld();
  return cam;
}

function drawFrame(ctx: CanvasRenderingContext2D, f: Plot3D, b: Box3, orientation: [number, number], size: PlotSize, zoom = 1): void {
  const norm = normalizer(b, f.constrained);
  const scene = new THREE.Scene();
  const lights = lightsOf(f);
  for (const s of f.surfaces) scene.add(...surfaceObjects(s, f, norm, b, lights));
  for (const l of f.lines) scene.add(lineObject(l.xyz, l.color, l.style, norm));
  const cam = camera(orientation, size.w / size.h, zoom);
  if (lights === null) {
    // padrão: luz ambiente e uma luz que acompanha quem olha
    const head = new THREE.DirectionalLight(0xffffff, 1.1);
    head.position.copy(cam.position);
    scene.add(new THREE.AmbientLight(0xffffff, 1.9), head);
  } else if (lights !== 'flat') scene.add(...sceneLights(lights));
  const edges = axesSegments(f, b, norm);
  if (edges.length > 0) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(edges, 3));
    scene.add(new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0x000000 })));
  }
  const r = renderer();
  // um renderizador WebGL só para todos os gráficos: cada um usa o seu tamanho
  const cur = r.getSize(new THREE.Vector2());
  if (cur.x !== size.w || cur.y !== size.h) r.setSize(size.w, size.h, false);
  r.render(scene, cam);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.drawImage(r.domElement, 0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
  drawAxisText(ctx, f, b, norm, cam, size);
  if (f.title) {
    ctx.font = '13px "Helvetica Neue", Helvetica, Arial, sans-serif';
    ctx.fillStyle = '#000';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(f.title, size.w / 2, 8);
  }
  scene.traverse((o) => {
    const m = o as THREE.Mesh;
    m.geometry?.dispose();
    (m.material as THREE.Material | undefined)?.dispose?.();
  });
}

/** Luzes pedidas pelo gráfico, paradas em relação a ele (com intensidade π a cor sai como foi dada). */
function sceneLights({ ambient, lights }: LightSet): THREE.Light[] {
  // lidas como cores de tela: como valores lineares tudo saía quase branco
  const color = (rgb: number[]) => new THREE.Color().setRGB(rgb[0], rgb[1], rgb[2], THREE.SRGBColorSpace);
  const directed = lights.map(([phi, theta, ...rgb]) => {
    const [p, t] = [phi, theta].map((d) => (d * Math.PI) / 180);
    const light = new THREE.DirectionalLight(color(rgb), Math.PI);
    light.position.set(Math.cos(t) * Math.sin(p), Math.sin(t) * Math.sin(p), Math.cos(p));
    return light;
  });
  return [new THREE.AmbientLight(color(ambient), Math.PI), ...directed];
}

/** Arestas da caixa (boxed/frame) ou eixos pela origem (normal). */
function axesSegments(f: Plot3D, b: Box3, norm: ReturnType<typeof normalizer>): number[] {
  if (f.axes === 'none') return [];
  const out: number[] = [];
  const seg = (p: [number, number, number], q: [number, number, number]) => out.push(...norm(...p), ...norm(...q));
  const [x0, x1] = b.x, [y0, y1] = b.y, [z0, z1] = b.z;
  if (f.axes === 'boxed') {
    for (const y of [y0, y1]) for (const z of [z0, z1]) seg([x0, y, z], [x1, y, z]);
    for (const x of [x0, x1]) for (const z of [z0, z1]) seg([x, y0, z], [x, y1, z]);
    for (const x of [x0, x1]) for (const y of [y0, y1]) seg([x, y, z0], [x, y, z1]);
  } else if (f.axes === 'frame') {
    seg([x0, y0, z0], [x1, y0, z0]);
    seg([x0, y0, z0], [x0, y1, z0]);
    seg([x0, y0, z0], [x0, y0, z1]);
  } else {
    const c = (r: Range) => (r[0] <= 0 && r[1] >= 0 ? 0 : r[0]);
    const ox = c(b.x), oy = c(b.y), oz = c(b.z);
    seg([x0, oy, oz], [x1, oy, oz]);
    seg([ox, y0, oz], [ox, y1, oz]);
    seg([ox, oy, z0], [ox, oy, z1]);
  }
  return out;
}

/** Números das marcas e rótulos dos eixos, projetados sobre a imagem. */
function drawAxisText(ctx: CanvasRenderingContext2D, f: Plot3D, b: Box3, norm: ReturnType<typeof normalizer>, cam: THREE.Camera, size: PlotSize): void {
  if (f.axes === 'none') return;
  type P3 = [number, number, number];
  const project = (p: P3): [number, number] => {
    const v = new THREE.Vector3(...norm(...p)).project(cam);
    return [((v.x + 1) / 2) * size.w, ((1 - v.y) / 2) * size.h];
  };
  ctx.font = FONT;
  ctx.fillStyle = '#000';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const ranges = [b.x, b.y, b.z];
  const center = project([(b.x[0] + b.x[1]) / 2, (b.y[0] + b.y[1]) / 2, (b.z[0] + b.z[1]) / 2]);
  for (let k = 0; k < 3; k++) {
    // aresta onde ficam os números: na caixa, a de baixo (x, y) ou a da esquerda (z);
    // nos eixos "normal", o próprio eixo pela origem
    let edge: P3;
    if (f.axes === 'normal') {
      edge = ranges.map((r) => (r[0] <= 0 && r[1] >= 0 ? 0 : r[0])) as P3;
    } else {
      const others = [0, 1, 2].filter((j) => j !== k);
      const options: P3[] = [];
      for (const a of ranges[others[0]]) for (const c of ranges[others[1]]) {
        const p: P3 = [0, 0, 0];
        p[others[0]] = a;
        p[others[1]] = c;
        options.push(p);
      }
      const mid = (p: P3) => { const q: P3 = [...p]; q[k] = (ranges[k][0] + ranges[k][1]) / 2; return project(q); };
      edge = options.reduce((best, p) => {
        const [mx, my] = mid(p), [bx, by] = mid(best);
        return k === 2 ? (mx < bx ? p : best) : (my > by ? p : best);
      });
    }
    const r = ranges[k];
    const ticks = niceTicks(r[0], r[1], 4);
    const step = ticks.length > 1 ? ticks[1] - ticks[0] : 1;
    const at = (t: number): [number, number] => {
      const p: P3 = [...edge];
      p[k] = t;
      const [x, y] = project(p);
      // empurra o texto para fora, na direção oposta ao centro da caixa
      const dx = x - center[0], dy = y - center[1];
      const len = Math.hypot(dx, dy) || 1;
      return [x + (dx / len) * 14, y + (dy / len) * 14];
    };
    for (const t of ticks) ctx.fillText(tickLabel(t, step), ...at(t));
    const label = f.labels[k];
    if (label) {
      const [x, y] = at((r[0] + r[1]) / 2);
      const dx = x - center[0], dy = y - center[1];
      const len = Math.hypot(dx, dy) || 1;
      ctx.fillText(label, x + (dx / len) * 16, y + (dy / len) * 16);
    }
  }
}
