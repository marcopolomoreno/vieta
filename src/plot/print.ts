/**
 * Imprime uma AST do `giac-parse` de volta em forma linear que o Giac lê. Usado para
 * substituir valores numa expressão (quadros de animação) e para mandar ao Giac o que o
 * compilador de `compile.ts` não sabe calcular. Parênteses generosos: o texto não é mostrado.
 */
import type { Node } from '../render/giac-parse';

export function printNode(n: Node): string {
  switch (n.t) {
    case 'num': return n.v;
    case 'name': return /^[A-Za-z_~][A-Za-z0-9_~]*$/.test(n.v) ? n.v : `\`${n.v}\``;
    case 'str': return `"${n.v.replace(/"/g, '""')}"`;
    case 'call': return `${wrap(n.f)}(${n.args.map(printNode).join(',')})`;
    case 'index': return `${wrap(n.base)}[${n.args.map(printNode).join(',')}]`;
    case 'list': return `[${n.items.map(printNode).join(',')}]`;
    case 'set': return `{${n.items.map(printNode).join(',')}}`;
    case 'seq': return n.items.map(printNode).join(',');
    case 'bin': return /^[a-z]/.test(n.op) ? `(${printNode(n.l)}) ${n.op} (${printNode(n.r)})` : `(${printNode(n.l)})${n.op}(${printNode(n.r)})`;
    case 'neg': return `(-(${printNode(n.e)}))`;
    case 'not': return `(not (${printNode(n.e)}))`;
    case 'fact': return `(${printNode(n.e)})!`;
  }
}

const wrap = (n: Node) => (n.t === 'name' ? printNode(n) : `(${printNode(n)})`);

/** Troca os nomes de `values` pelos números dados. */
export function substitute(n: Node, values: ReadonlyMap<string, number>): Node {
  const go = (m: Node): Node => {
    switch (m.t) {
      case 'name': {
        const v = values.get(m.v);
        return v === undefined ? m : v < 0 ? { t: 'neg', e: { t: 'num', v: String(-v) } } : { t: 'num', v: numText(v) };
      }
      case 'call': return { t: 'call', f: go(m.f), args: m.args.map(go) };
      case 'index': return { t: 'index', base: go(m.base), args: m.args.map(go) };
      case 'list':
      case 'set':
      case 'seq': return { ...m, items: m.items.map(go) };
      case 'bin': return { ...m, l: go(m.l), r: go(m.r) };
      case 'neg':
      case 'not':
      case 'fact': return { ...m, e: go(m.e) };
      default: return m;
    }
  };
  return go(n);
}

/** Número em texto que o Giac lê como float (`1e-07`, `2.0`). */
export function numText(v: number): string {
  if (!Number.isFinite(v)) return v > 0 ? 'infinity' : v < 0 ? '-infinity' : 'undef';
  const s = String(v);
  return /[.e]/.test(s) ? s : `${s}.0`;
}
