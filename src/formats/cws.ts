/**
 * Formato próprio .cws (Calc WorkSheet): JSON versionado.
 *
 * {
 *   "format": "calc-worksheet", "version": 1, "app": "Calc 0.1.0",
 *   "items": [
 *     { "kind": "section", "title": "...", "collapsed": false, "items": [ ... ] },
 *     { "kind": "group", "input": "diff(x^2,x);", "outputs": [ { "kind": "math", ... } ] },
 *     { "kind": "text", "text": "..." }
 *   ]
 * }
 *
 * As saídas ficam guardadas para a worksheet reabrir como foi salva (o kernel começa limpo).
 * Ao mudar o formato: incrementar FORMAT_VERSION e escrever a migração em `migrate`.
 */
import type { Output } from '../kernel/engine';
import { type Item, type Worksheet, group, para, section } from '../worksheet/model';

export const FORMAT = 'calc-worksheet';
export const FORMAT_VERSION = 1;

export class CwsError extends Error {}

type SavedItem =
  | { kind: 'section'; title: string; collapsed: boolean; items: SavedItem[] }
  | { kind: 'group'; input: string; outputs: Output[] }
  | { kind: 'text'; text: string };

export function serialize(ws: Worksheet, app = 'Calc'): string {
  const save = (it: Item): SavedItem => {
    switch (it.kind) {
      case 'section': return { kind: 'section', title: it.title, collapsed: it.collapsed, items: it.children.map(save) };
      case 'group': return { kind: 'group', input: it.input, outputs: it.outputs };
      case 'text': return { kind: 'text', text: it.text };
    }
  };
  return JSON.stringify({ format: FORMAT, version: FORMAT_VERSION, app, items: ws.items.map(save) }, null, 1) + '\n';
}

const OUTPUT_KINDS = new Set(['math', 'code', 'print', 'warning', 'error']);

function isOutput(o: unknown): o is Output {
  if (typeof o !== 'object' || o === null) return false;
  const r = o as Record<string, unknown>;
  return typeof r.kind === 'string' && OUTPUT_KINDS.has(r.kind) && typeof r.text === 'string' &&
    (r.kind !== 'math' || typeof r.latex === 'string');
}

export function parse(json: string): Worksheet {
  let doc: unknown;
  try {
    doc = JSON.parse(json);
  } catch {
    throw new CwsError('O arquivo não é uma worksheet do Calc (JSON inválido).');
  }
  const d = doc as Record<string, unknown>;
  if (typeof d !== 'object' || d === null || d.format !== FORMAT) {
    throw new CwsError('O arquivo não é uma worksheet do Calc.');
  }
  if (typeof d.version !== 'number' || d.version > FORMAT_VERSION) {
    throw new CwsError(`Worksheet salva por uma versão mais nova do Calc (formato ${String(d.version)}).`);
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
