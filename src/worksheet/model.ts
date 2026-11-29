/**
 * Modelo da worksheet: uma árvore de seções, grupos de execução e parágrafos de texto,
 * como no Maple clássico. Funções puras de navegação e edição (mutam o array no lugar).
 */
import type { Output } from '../kernel/engine';

export interface Group {
  kind: 'group';
  id: string;
  input: string;
  outputs: Output[];
}

export interface Para {
  kind: 'text';
  id: string;
  text: string;
}

export interface Section {
  kind: 'section';
  id: string;
  title: string;
  collapsed: boolean;
  children: Item[];
}

export type Item = Group | Para | Section;

export interface Worksheet {
  items: Item[];
}

let counter = 0;
export const newId = (): string => `n${++counter}`;

export const group = (input = '', outputs: Output[] = []): Group => ({ kind: 'group', id: newId(), input, outputs });
export const para = (text = ''): Para => ({ kind: 'text', id: newId(), text });
export const section = (title = '', children: Item[] = []): Section => ({
  kind: 'section', id: newId(), title, collapsed: false, children,
});

export const emptyWorksheet = (): Worksheet => ({ items: [group()] });

/** Não há o que apagar: um só grupo, sem entrada nem saída. */
export function isBlank(ws: Worksheet): boolean {
  const [first, ...rest] = ws.items;
  return rest.length === 0 && first?.kind === 'group' && first.input === '' && first.outputs.length === 0;
}

export interface Location {
  item: Item;
  /** Array que contém o item (raiz ou `children` de uma seção). */
  siblings: Item[];
  index: number;
  parent: Section | null;
}

export function locate(ws: Worksheet, id: string): Location | null {
  const walk = (siblings: Item[], parent: Section | null): Location | null => {
    for (let index = 0; index < siblings.length; index++) {
      const item = siblings[index];
      if (item.id === id) return { item, siblings, index, parent };
      if (item.kind === 'section') {
        const found = walk(item.children, item);
        if (found) return found;
      }
    }
    return null;
  };
  return walk(ws.items, null);
}

/** Todos os itens em ordem de documento (seções antes dos filhos). */
export function flatten(items: Item[]): Item[] {
  return items.flatMap((it) => (it.kind === 'section' ? [it, ...flatten(it.children)] : [it]));
}

export const groups = (ws: Worksheet): Group[] => flatten(ws.items).filter((i): i is Group => i.kind === 'group');

/** Itens que aparecem na tela, em ordem: seção recolhida não mostra os filhos. */
export function visibleItems(items: Item[]): Item[] {
  return items.flatMap((it) => (it.kind === 'section' && !it.collapsed ? [it, ...visibleItems(it.children)] : [it]));
}

/** Próximo grupo depois de `id` em ordem de documento, ou null. */
export function nextGroup(ws: Worksheet, id: string): Group | null {
  const all = flatten(ws.items);
  const i = all.findIndex((x) => x.id === id);
  return (all.slice(i + 1).find((x) => x.kind === 'group') as Group | undefined) ?? null;
}

export function insertAfter(ws: Worksheet, id: string | null, item: Item): void {
  const loc = id ? locate(ws, id) : null;
  if (!loc) ws.items.push(item);
  else loc.siblings.splice(loc.index + 1, 0, item);
}

export function insertBefore(ws: Worksheet, id: string, item: Item): void {
  const loc = locate(ws, id);
  if (!loc) ws.items.unshift(item);
  else loc.siblings.splice(loc.index, 0, item);
}

/** Remove o item; a worksheet nunca fica vazia (sobra um grupo). Devolve o vizinho para foco. */
export function remove(ws: Worksheet, id: string): Item | null {
  const loc = locate(ws, id);
  if (!loc) return null;
  const all = flatten(ws.items);
  const pos = all.indexOf(loc.item);
  loc.siblings.splice(loc.index, 1);
  if (ws.items.length === 0) ws.items.push(group());
  const remaining = flatten(ws.items);
  return remaining[Math.min(Math.max(pos - 1, 0), remaining.length - 1)] ?? null;
}

/**
 * Remove vários itens de uma vez (seleção que atravessa grupos). Seções removidas levam os
 * filhos. Devolve o item que fica no lugar, para foco; a worksheet nunca fica vazia.
 */
export function removeMany(ws: Worksheet, ids: ReadonlySet<string>): Item | null {
  const all = visibleItems(ws.items);
  const first = all.findIndex((x) => ids.has(x.id));
  if (first < 0) return null;
  const prune = (items: Item[]): Item[] =>
    items.filter((it) => !ids.has(it.id)).map((it) => {
      if (it.kind === 'section') it.children = prune(it.children);
      return it;
    });
  ws.items = prune(ws.items);
  if (ws.items.length === 0) ws.items.push(group());
  const remaining = visibleItems(ws.items);
  const before = all.slice(0, first).reverse().find((x) => remaining.some((r) => r.id === x.id));
  return (before && remaining.find((r) => r.id === before.id)) ?? remaining[0] ?? null;
}

/**
 * Itens de uma seleção que vai da linha `anchor` à linha `head`, em qualquer ordem. Uma seção
 * entra inteira (e os filhos não são listados) quando uma das pontas é o título dela ou quando
 * o intervalo cobre tudo o que ela mostra; senão contam só os filhos que estão no intervalo.
 */
export function selectRange(ws: Worksheet, anchor: string, head: string): string[] {
  const rows = visibleItems(ws.items);
  const ends = [anchor, head].map((id) => rows.findIndex((x) => x.id === id));
  if (ends.includes(-1)) return [];
  const from = Math.min(...ends);
  const to = Math.max(...ends.map((i) => i + visibleItems([rows[i]]).length - 1));
  const inRange = new Set(rows.slice(from, to + 1).map((x) => x.id));
  const pick = (items: Item[]): string[] =>
    items.flatMap((it) => {
      if (visibleItems([it]).every((x) => inRange.has(x.id))) return [it.id];
      return it.kind === 'section' && !it.collapsed ? pick(it.children) : [];
    });
  return pick(ws.items);
}

/**
 * Nova ponta da seleção com Shift+↑ (`dir` -1) ou Shift+↓ (1): a próxima linha que muda o que
 * está selecionado, ou null no começo/fim da worksheet.
 */
export function stepSelection(ws: Worksheet, anchor: string, head: string, dir: -1 | 1): string | null {
  const rows = visibleItems(ws.items);
  const current = selectRange(ws, anchor, head).join();
  const a = rows.findIndex((x) => x.id === anchor);
  let i = rows.findIndex((x) => x.id === head);
  if (a < 0 || i < 0) return null;
  // descendo a partir do título de uma seção que já está inteira: pula os filhos dela
  if (dir === 1 && i >= a) i += visibleItems([rows[i]]).length - 1;
  for (i += dir; rows[i]; i += dir) {
    if (selectRange(ws, anchor, rows[i].id).join() !== current) return rows[i].id;
  }
  return null;
}

/** Texto dos itens selecionados, para copiar: entradas, parágrafos e títulos (sem as saídas). */
export function itemsText(ws: Worksheet, ids: readonly string[]): string {
  return ids
    .flatMap((id) => {
      const item = locate(ws, id)?.item;
      return item ? flatten([item]) : [];
    })
    .map((it) => (it.kind === 'group' ? it.input : it.kind === 'text' ? it.text : it.title))
    .filter((t) => t !== '')
    .join('\n');
}

/** Recuar: coloca o item numa nova seção (no lugar dele). Devolve a seção. */
export function wrapInSection(ws: Worksheet, id: string): Section | null {
  const loc = locate(ws, id);
  if (!loc) return null;
  const sec = section('', [loc.item]);
  loc.siblings.splice(loc.index, 1, sec);
  return sec;
}

/** Desrecuar: tira o item da seção que o contém, colocando-o logo depois dela. */
export function outdent(ws: Worksheet, id: string): boolean {
  const loc = locate(ws, id);
  if (!loc || !loc.parent) return false;
  const parentLoc = locate(ws, loc.parent.id)!;
  loc.siblings.splice(loc.index, 1);
  parentLoc.siblings.splice(parentLoc.index + 1, 0, loc.item);
  if (loc.parent.children.length === 0) parentLoc.siblings.splice(parentLoc.index, 1);
  return true;
}

/**
 * Reexecução de um grupo: o n-ésimo gráfico novo herda o tamanho que o usuário deu ao n-ésimo
 * gráfico de antes.
 */
export function inheritPlotSizes(before: readonly Output[], after: Output[]): void {
  const sizes = before.flatMap((o) => (o.kind === 'plot' ? [o.size] : []));
  let k = 0;
  for (const o of after) {
    if (o.kind !== 'plot') continue;
    const s = sizes[k++];
    if (s && !o.size) o.size = { ...s };
  }
}
