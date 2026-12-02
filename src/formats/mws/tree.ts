/**
 * Leitor do formato .mws (worksheet clássica): texto com listas entre chaves aninhadas,
 *   {TAG arg arg {TAG ...} ...}
 * onde cada argumento é número, string ou outra lista.
 *
 * Detalhes do formato, levantados em arquivos reais (VERSION 3 a 6):
 * - As linhas são quebradas a cada ~70 caracteres em QUALQUER ponto, inclusive no meio de
 *   strings e números. Por isso todas as quebras de linha literais são descartadas.
 * - Quando a quebra cai logo depois de um espaço, o Maple grava `\+` antes dela (para o espaço
 *   não se perder); `\+` não gera caractere.
 * - Dentro de strings: `\n` é quebra de linha real, `\"`, `\\`, `\{`, `\}` são o próprio caractere, e
 *   `\ddd` (três dígitos octais) é um caractere fora do ASCII (`\347` = ç).
 * - Strings vêm precedidas do comprimento (ex.: MPLTEXT 1 0 18 "..."); o parser não depende dele,
 *   mas `stringLengthMismatches` serve para conferir a decodificação.
 */

export type MwsValue = number | string | MwsNode;

export interface MwsNode {
  tag: string;
  args: MwsValue[];
}

export class MwsSyntaxError extends Error {}

export function parseMwsTree(source: string): MwsNode[] {
  const s = source.replace(/\r?\n|\r/g, '');
  let i = 0;
  const nodes: MwsNode[] = [];

  const skipWs = () => {
    while (i < s.length && (s[i] === ' ' || s[i] === '\t')) i++;
  };

  function readString(): string {
    i++; // abre aspas
    let out = '';
    while (i < s.length) {
      const c = s[i];
      if (c === '\\') {
        const e = s[i + 1];
        if (e === undefined) break;
        const octal = /^[0-3][0-7][0-7]/.exec(s.slice(i + 1, i + 4));
        if (octal) {
          // caractere fora do ASCII (ç, ã, é...): `\347` é o byte 0xE7 do Windows-1252
          out += String.fromCharCode(parseInt(octal[0], 8));
          i += 4;
          continue;
        }
        if (e === 'n') out += '\n';
        else if (e === '+') { /* continuação de linha: nada */ }
        else out += e;
        i += 2;
        continue;
      }
      if (c === '"') {
        i++;
        return out;
      }
      out += c;
      i++;
    }
    throw new MwsSyntaxError('string sem fechamento');
  }

  function readNode(): MwsNode {
    i++; // {
    const m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(s.slice(i, i + 64));
    if (!m) throw new MwsSyntaxError(`esperava nome de elemento na posição ${i}`);
    const node: MwsNode = { tag: m[0], args: [] };
    i += m[0].length;
    for (;;) {
      skipWs();
      if (i >= s.length) throw new MwsSyntaxError(`{${node.tag} sem fechamento`);
      const c = s[i];
      if (c === '}') {
        i++;
        return node;
      }
      if (c === '{') node.args.push(readNode());
      else if (c === '"') node.args.push(readString());
      else {
        const t = /^[^\s{}"]+/.exec(s.slice(i, i + 64))![0];
        i += t.length;
        node.args.push(/^-?\d+(\.\d+)?$/.test(t) ? Number(t) : t);
      }
    }
  }

  for (;;) {
    while (i < s.length && /\s/.test(s[i])) i++;
    if (i >= s.length) break;
    if (s[i] !== '{') throw new MwsSyntaxError(`conteúdo inesperado na posição ${i}: ${s.slice(i, i + 20)}`);
    nodes.push(readNode());
  }
  return nodes;
}

/** Filhos que são elementos (ignora números e strings). */
export const children = (n: MwsNode): MwsNode[] => n.args.filter((a): a is MwsNode => typeof a === 'object');

/** Primeira string entre os argumentos, ou ''. */
export const firstString = (n: MwsNode): string => (n.args.find((a) => typeof a === 'string') as string | undefined) ?? '';

/**
 * Confere o comprimento declarado antes das strings de MPLTEXT/TEXT (o número imediatamente
 * anterior à string). Devolve quantas não batem; serve de diagnóstico da decodificação.
 */
export function stringLengthMismatches(nodes: MwsNode[]): number {
  let bad = 0;
  const walk = (n: MwsNode) => {
    if (n.tag === 'MPLTEXT' || n.tag === 'TEXT') {
      const si = n.args.findIndex((a) => typeof a === 'string');
      const len = n.args[si - 1];
      if (si > 0 && typeof len === 'number' && len !== (n.args[si] as string).length) bad++;
    }
    children(n).forEach(walk);
  };
  nodes.forEach(walk);
  return bad;
}
