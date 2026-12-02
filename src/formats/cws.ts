/**
 * Formato próprio .vws (worksheet do Vieta): JSON versionado. O módulo e a extensão antiga .cws
 * (do tempo em que o app era o Calc) mantêm o nome `cws`; o .cws ainda abre.
 *
 * {
 *   "format": "vieta-worksheet", "version": 1, "app": "Vieta 0.1.0",
 *   "items": [
 *     { "kind": "section", "title": "...", "collapsed": false, "items": [ ... ] },
 *     { "kind": "group", "input": "diff(x^2,x);", "outputs": [ { "kind": "math", ... } ] },
 *     { "kind": "text", "text": "..." }
 *   ]
 * }
 *
 * As saídas ficam guardadas para a worksheet reabrir como foi salva (o kernel começa limpo).
 * Gráfico redimensionado com o mouse leva `"size": { "w": 600, "h": 420 }` (opcional; desde
 * 2026-11-29, sem mudar a versão: quem não conhece o campo o ignora).
 * Gráfico 3D pode levar `shading` em cada superfície e `lightmodel`, `lights` e `ambient`;
 * uma superfície pode ser uma malha (`tri` e `edges`, com `nu` e `nv` zero, que um app antigo
 * não desenha). Tudo opcional, desde 2026-11-30, também sem mudar a versão.
 * Superfície com `color = f(x, y)` leva `hue`: um matiz (0 a 1) por vértice, na ordem de `xyz`
 * (opcional, desde 2026-12-02, sem mudar a versão; um app antigo a desenha pelo sombreamento).
 * Ao mudar o formato: incrementar FORMAT_VERSION e escrever a migração em `migrate`.
 * Arquivos gravados quando o app se chamava Calc trazem "calc-worksheet" e abrem igual.
 */
import type { Output } from '../kernel/engine';
import { SHADINGS } from '../plot/shading';
import type { PlotFrame } from '../plot/types';
import { type Item, type Worksheet, group, para, section } from '../worksheet/model';

export const FORMAT = 'vieta-worksheet';
const OLD_FORMATS = new Set(['calc-worksheet']);
export const FORMAT_VERSION = 1;

export class CwsError extends Error {}

type SavedItem =
  | { kind: 'section'; title: string; collapsed: boolean; items: SavedItem[] }
  | { kind: 'group'; input: string; outputs: Output[] }
  | { kind: 'text'; text: string };

export function serialize(ws: Worksheet, app = 'Vieta'): string {
  const save = (it: Item): SavedItem => {
    switch (it.kind) {
      case 'section': return { kind: 'section', title: it.title, collapsed: it.collapsed, items: it.children.map(save) };
      case 'group': return { kind: 'group', input: it.input, outputs: it.outputs.map(withoutSources) };
      case 'text': return { kind: 'text', text: it.text };
    }
  };
  return JSON.stringify({ format: FORMAT, version: FORMAT_VERSION, app, items: ws.items.map(save) }, null, 1) + '\n';
}

/** A fonte de reamostragem das curvas (ver `CurveSource`) só vale em memória: não vai para o arquivo. */
function withoutSources(o: Output): Output {
  if (o.kind !== 'plot') return o;
  const strip = (f: PlotFrame): PlotFrame => (f.dim === 2 && f.curves.some((c) => c.source) ? { ...f, curves: f.curves.map(({ source: _, ...c }) => c) } : f);
  return { ...o, plot: { ...o.plot, frames: o.plot.frames.map(strip) } };
}

const OUTPUT_KINDS = new Set(['math', 'code', 'print', 'text', 'warning', 'error']);

function isOutput(o: unknown): o is Output {
  if (typeof o !== 'object' || o === null) return false;
  const r = o as Record<string, unknown>;
  if (r.kind === 'plot') {
    // tamanho estranho: fica o padrão (o gráfico continua)
    const z = r.size as { w?: unknown; h?: unknown } | undefined;
    const ok = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v >= 50 && v <= 5000;
    if (r.size !== undefined && !(z && ok(z.w) && ok(z.h))) delete r.size;
    return isPlot(r.plot);
  }
  return typeof r.kind === 'string' && OUTPUT_KINDS.has(r.kind) && typeof r.text === 'string' &&
    (r.kind !== 'math' || typeof r.latex === 'string');
}

/**
 * Gráfico guardado: o JSON troca NaN (quebra de traço) por null; aqui volta a ser NaN.
 * Estrutura estranha = descarta a saída (a worksheet é reexecutável).
 */
function isPlot(p: unknown): boolean {
  if (typeof p !== 'object' || p === null) return false;
  const frames = (p as { frames?: unknown }).frames;
  if (!Array.isArray(frames) || frames.length === 0) return false;
  const nums = (a: unknown) => Array.isArray(a) && a.every((v) => v === null || typeof v === 'number');
  const fix = (a: (number | null)[]) => a.forEach((v, i) => { if (v === null) a[i] = NaN; });
  for (const f of frames as Record<string, unknown>[]) {
    if (f?.dim === 2) {
      if (!Array.isArray(f.curves) || !Array.isArray(f.texts)) return false;
      for (const c of f.curves as { xy: unknown }[]) { if (!nums(c?.xy)) return false; fix(c.xy as (number | null)[]); }
    } else if (f?.dim === 3) {
      if (!Array.isArray(f.surfaces) || !Array.isArray(f.lines)) return false;
      for (const s of [...(f.surfaces as { xyz: unknown }[]), ...(f.lines as { xyz: unknown }[])]) { if (!nums(s?.xyz)) return false; fix(s.xyz as (number | null)[]); }
      for (const s of f.surfaces as { xyz: unknown[]; tri?: unknown; edges?: unknown; hue?: unknown }[]) {
        // cor como função: um matiz por vértice; formato estranho = a superfície volta ao sombreamento
        if (s.hue !== undefined) {
          if (nums(s.hue) && (s.hue as unknown[]).length === s.xyz.length / 3) fix(s.hue as (number | null)[]);
          else delete s.hue;
        }
        // índices de vértices que existem
        const within = (a: unknown) => a === undefined || (Array.isArray(a) && a.every((v) => Number.isInteger(v) && v >= 0 && v < s.xyz.length / 3));
        if (!within(s.tri) || !within(s.edges)) return false;
      }
      dropBadLighting(f);
    } else return false;
  }
  return true;
}

/** Sombreamento ou luz com formato estranho: fica o padrão (o gráfico continua). */
function dropBadLighting(f: Record<string, unknown>): void {
  const numbers = (a: unknown, n: number) => Array.isArray(a) && a.length === n && a.every((v) => typeof v === 'number' && Number.isFinite(v));
  for (const s of f.surfaces as Record<string, unknown>[]) if (s.shading !== undefined && !(SHADINGS as readonly unknown[]).includes(s.shading)) delete s.shading;
  if (f.lightmodel !== undefined && !/^(none|light[1-4])$/.test(String(f.lightmodel))) delete f.lightmodel;
  if (f.lights !== undefined && !(Array.isArray(f.lights) && f.lights.every((l) => numbers(l, 5)))) delete f.lights;
  if (f.ambient !== undefined && !numbers(f.ambient, 3)) delete f.ambient;
}

export function parse(json: string): Worksheet {
  let doc: unknown;
  try {
    doc = JSON.parse(json);
  } catch {
    throw new CwsError('O arquivo não é uma worksheet do Vieta (JSON inválido).');
  }
  const d = doc as Record<string, unknown>;
  if (typeof d !== 'object' || d === null || (d.format !== FORMAT && !OLD_FORMATS.has(d.format as string))) {
    throw new CwsError('O arquivo não é uma worksheet do Vieta.');
  }
  if (typeof d.version !== 'number' || d.version > FORMAT_VERSION) {
    throw new CwsError(`Worksheet salva por uma versão mais nova do Vieta (formato ${String(d.version)}).`);
  }
  const migrated = migrate(d);

  const load = (raw: unknown, path: string): Item => {
    const r = raw as Record<string, unknown>;
    switch (r?.kind) {
      case 'section': {
        if (!Array.isArray(r.items)) throw new CwsError(`Seção sem itens em ${path}.`);
        const s = section(String(r.title ?? ''), r.items.map((x, i) => load(x, `${path}.${i}`)));
        s.collapsed = r.collapsed === true;
        return s;
      }
      case 'group': {
        const outputs = Array.isArray(r.outputs) ? r.outputs.filter(isOutput) : [];
        return group(String(r.input ?? ''), outputs);
      }
      case 'text':
        return para(String(r.text ?? ''));
      default:
        throw new CwsError(`Item desconhecido em ${path}.`);
    }
  };

  if (!Array.isArray(migrated.items)) throw new CwsError('Worksheet sem itens.');
  const items = migrated.items.map((x, i) => load(x, `items.${i}`));
  return { items: items.length > 0 ? items : [group()] };
}

/** Converte versões antigas para a atual. Por enquanto só existe a versão 1. */
function migrate(d: Record<string, unknown>): Record<string, unknown> {
  return d;
}
