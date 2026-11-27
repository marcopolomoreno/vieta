/**
 * Converte a árvore de um .mws numa worksheet do Vieta: seções, parágrafos de texto e
 * entradas. As saídas guardadas (XPPMATH, GLPLOT2D, mensagens) são ignoradas, porque a
 * worksheet é reexecutada.
 *
 * Estrutura relevante do .mws:
 *   {SECT <recolhida 0|1> {PARA <estilo> "" ... {TEXT ... "Título"}} <itens>...}
 *   {EXCHG {PARA 0 "" ... {TEXT ...}}               ← texto antes da entrada
 *          {PARA 0 "> " ... {MPLTEXT 1 0 n "..."}}  ← uma linha de entrada
 *          {PARA 0 "> " ... {XPPEDIT 18 0 "linear" "codificado"}}  ← entrada 2D
 *          {PARA 11 "" 1 "" {XPPMATH ...}}}         ← saída (ignorada)
 *   {USTYLETAB {PSTYLE "Maple Output" -1 11 ...} ...} ← nome de cada estilo de parágrafo
 */
import { type Item, type Section, type Worksheet, group, para, section } from '../../worksheet/model';
import { type MwsNode, children, firstString, parseMwsTree, stringLengthMismatches } from './tree';

export interface MwsImport {
  worksheet: Worksheet;
  /** Versão declarada no arquivo, ex.: "4 0" (Maple 6/7). */
  version: string;
  stats: { sections: number; groups: number; texts: number; lengthMismatches: number };
}

/** Estilos de parágrafo que são saída do Maple (não texto do autor). */
const OUTPUT_STYLE = /output|error|warning|plot|diagnostic/i;

export function importMws(source: string): MwsImport {
  const nodes = parseMwsTree(source);
  const versionNode = nodes.find((n) => n.tag === 'VERSION');
  const version = versionNode ? versionNode.args.filter((a) => typeof a === 'number').join(' ') : '?';

  const styles = new Map<number, string>();
  for (const tab of nodes.filter((n) => n.tag === 'USTYLETAB')) {
    for (const ps of children(tab).filter((c) => c.tag === 'PSTYLE')) {
      const [name, , index] = ps.args;
      if (typeof name === 'string' && typeof index === 'number') styles.set(index, name);
    }
  }

  const stats = { sections: 0, groups: 0, texts: 0, lengthMismatches: stringLengthMismatches(nodes) };
  const isOutputPara = (p: MwsNode) => {
    const style = styles.get(p.args[0] as number);
    if (style) return OUTPUT_STYLE.test(style);
    return children(p).some((c) => /^(XPPMATH|GLPLOT2D|GLPLOT3D|INLPLOT|PLOTDATA)$/.test(c.tag));
  };

  function convertList(list: MwsNode[]): Item[] {
    return list.flatMap((n) => {
      switch (n.tag) {
        case 'SECT': return convertSection(n);
        case 'EXCHG': return convertExchange(children(n));
        case 'PARA': return convertExchange([n]);
        default: return [];
      }
    });
  }

  function convertSection(n: MwsNode): Item[] {
    const kids = children(n);
    const head = kids[0]?.tag === 'PARA' ? kids[0] : null;
    const body = convertList(head ? kids.slice(1) : kids);
    if (!head) return body; // SECT sem título (o envelope de nível mais alto)
    stats.sections++;
    const s: Section = section(paraText(head).replace(/\s+/g, ' ').trim(), body);
    s.collapsed = n.args[0] === 1;
    return [s];
  }

  function convertExchange(paras: MwsNode[]): Item[] {
    const items: Item[] = [];
    const lines: string[] = [];
    let sawInput = false;
    for (const p of paras.filter((x) => x.tag === 'PARA')) {
      if (isInputPara(p)) {
        sawInput = true;
        lines.push(inputText(p));
      } else if (!sawInput && !isOutputPara(p)) {
        const text = paraText(p);
        if (text.trim() !== '') {
          items.push(para(text));
          stats.texts++;
        }
      }
      // parágrafos depois da entrada são saídas guardadas: ignorados
    }
    if (sawInput) {
      items.push(group(lines.join('\n')));
      stats.groups++;
    }
    return items;
  }

  const items = convertList(nodes);
  return { worksheet: { items: items.length > 0 ? items : [group()] }, version, stats };
}

function isInputPara(p: MwsNode): boolean {
  const prompt = p.args[1];
  return typeof prompt === 'string' && prompt.trim().startsWith('>') &&
    children(p).some((c) => c.tag === 'MPLTEXT' || c.tag === 'XPPEDIT');
}

/** Texto de entrada de um parágrafo: MPLTEXT ou a forma linear do XPPEDIT. */
function inputText(p: MwsNode): string {
  return children(p)
    .filter((c) => c.tag === 'MPLTEXT' || c.tag === 'XPPEDIT')
    .map((c) => (c.tag === 'MPLTEXT' ? (c.args.filter((a) => typeof a === 'string').pop() as string) ?? '' : firstString(c)))
    .join('');
}

/** Texto corrido de um parágrafo: TEXT, matemática em linha (XPPEDIT) e hyperlinks. */
function paraText(p: MwsNode): string {
  return children(p)
    .map((c) => {
      switch (c.tag) {
        case 'TEXT': return (c.args.filter((a) => typeof a === 'string').pop() as string) ?? '';
        case 'XPPEDIT': return firstString(c);
        case 'HYPERLNK': return firstString(c);
        case 'MPLTEXT': return (c.args.filter((a) => typeof a === 'string').pop() as string) ?? '';
        default: return '';
      }
    })
    .join('');
}
