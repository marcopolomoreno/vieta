/**
 * `?nome`: ajuda curta de um comando, em linhas de texto para a worksheet. Vem da tabela escrita à
 * mão (`topics.ts`) ou, para comandos que só têm shim, dos exemplos testados da própria tabela de
 * compatibilidade. Não usa o Giac: o `?` dele descreve comandos do Xcas, em inglês.
 */
import { SHIMS } from '../compat/shims';
import { TOPICS, type HelpTopic } from './topics';

const CURATED = new Map(TOPICS.map((t) => [t.name, t]));

/** Primeiro nome da lista que tem ajuda: `?plots,display`, `?plot[options]`, `?index[function]`. */
export function helpTopic(query: string): { topic: string; found: HelpTopic | null } {
  const names = query
    .replace(/^[\s?]+/, '')
    .split(/[\s,[\]/.]+/)
    .filter((n) => n !== '');
  // o comando costuma ser o último (`plots,display`) ou o primeiro (`plot[options]`)
  const ordered = [...names.slice().reverse(), ...names];
  for (const n of ordered) {
    const found = lookup(n);
    if (found) return { topic: n, found };
  }
  return { topic: names[names.length - 1] ?? '', found: null };
}

function lookup(name: string): HelpTopic | null {
  const curated = CURATED.get(name);
  if (curated) return curated;
  const shim = SHIMS.find((s) => s.maple === name && !s.loaded && s.examples.length > 0);
  if (!shim) return null;
  return {
    name,
    pkg: shim.pkg || undefined,
    summary: `Comando do Vieta no estilo do Maple${shim.pkg ? ` (pacote ${shim.pkg})` : ''}; ainda sem descrição escrita.`,
    syntax: [],
    examples: shim.examples.slice(0, 3).map(([input]) => (/[;:]\s*$/.test(input) ? input : `${input};`)),
    note: shim.note,
  };
}

/** Todos os nomes que têm ajuda, em ordem alfabética sem distinguir maiúsculas. */
export function helpNames(): string[] {
  const names = new Set(TOPICS.map((t) => t.name));
  for (const s of SHIMS) if (!s.loaded && s.examples.length > 0 && !s.maple.startsWith('calc_')) names.add(s.maple);
  return [...names].sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()));
}

function editDistance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cur = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = cur;
    }
  }
  return row[b.length];
}

/** Nomes com ajuda parecidos com o digitado (começam igual ou diferem em até 2 letras). */
export function similarNames(name: string, limit = 5): string[] {
  const low = name.toLowerCase();
  if (low === '') return [];
  return helpNames()
    .map((n) => ({ n, d: n.toLowerCase().startsWith(low) || low.startsWith(n.toLowerCase()) ? 0 : editDistance(low, n.toLowerCase()) }))
    .filter((x) => x.d <= Math.min(2, Math.floor(low.length / 2)))
    .sort((a, b) => a.d - b.d || a.n.length - b.n.length)
    .slice(0, limit)
    .map((x) => x.n);
}

/** Linhas de saída para `?consulta`. */
export function helpLines(query: string): string[] {
  const q = query.replace(/^[\s?]+/, '').trim();
  if (q === '' || /^(index|topics?)$/i.test(q)) {
    return ['Ajuda do Vieta: digite ?comando (por exemplo ?diff ou ?plot) para ver como se usa.', '', `Comandos com ajuda: ${helpNames().join(', ')}.`];
  }
  const { topic, found } = helpTopic(q);
  if (!found) {
    const near = similarNames(topic);
    return [`Sem ajuda para "${topic}" no Vieta.`, ...(near.length > 0 ? [`Talvez: ${near.join(', ')}.`] : []), 'Para ver a lista, digite ?'];
  }
  const out = [`${found.name}${found.pkg ? ` (pacote ${found.pkg}: with(${found.pkg}))` : ''} — ${found.summary}`];
  if (found.syntax.length > 0) out.push('', 'Chamada:', ...found.syntax.map((s) => `  ${s}`));
  if (found.examples.length > 0) out.push('', 'Exemplos:', ...found.examples.map((e) => `  ${e}`));
  if (found.note) out.push('', `Obs.: ${found.note}`);
  if (found.see && found.see.length > 0) out.push('', `Veja também: ${found.see.join(', ')}.`);
  return out;
}
