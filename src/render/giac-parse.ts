/**
 * Parser da saída linear do Giac (o que `string(ans())` devolve) para uma AST.
 * Só precisa entender expressões *impressas* pelo Giac, não a linguagem inteira.
 * Qualquer coisa fora disso lança ParseError, e quem chama usa um fallback em texto.
 */

export type Node =
  | { t: 'num'; v: string }
  | { t: 'name'; v: string }
  | { t: 'str'; v: string }
  | { t: 'call'; f: Node; args: Node[] }
  | { t: 'index'; base: Node; args: Node[] }
  | { t: 'list'; items: Node[] }
  | { t: 'set'; items: Node[] }
  | { t: 'seq'; items: Node[] }
  | { t: 'bin'; op: string; l: Node; r: Node }
  | { t: 'neg'; e: Node }
  | { t: 'not'; e: Node }
  | { t: 'fact'; e: Node };

export class ParseError extends Error {}

type Tok = { k: 'num' | 'name' | 'str' | 'op' | 'eof'; v: string };

const OPS = [':=', '->', '..', '<=', '>=', '<>', '@@', '&*', '=', '<', '>', '+', '-', '*', '/', '^', '!', ',', '(', ')', '[', ']', '{', '}', '$', '@'];
const WORD_OPS = new Set(['and', 'or', 'xor', 'implies', 'not', 'mod', 'union', 'intersect', 'minus']);

function tokenize(s: string): Tok[] {
  const toks: Tok[] = [];
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (/\s/.test(c)) { i++; continue; }
    if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(s[i + 1] ?? '') && s[i + 1] !== '.')) {
      const m = /^(?:[0-9]+(?:\.(?!\.)[0-9]*)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?/.exec(s.slice(i))!;
      toks.push({ k: 'num', v: m[0] });
      i += m[0].length;
      continue;
    }
    if (/[A-Za-z_~]/.test(c)) {
      const m = /^[A-Za-z_~][A-Za-z0-9_~]*/.exec(s.slice(i))!;
      toks.push({ k: WORD_OPS.has(m[0]) ? 'op' : 'name', v: m[0] });
      i += m[0].length;
      continue;
    }
    if (c === '`') {
      const j = s.indexOf('`', i + 1);
      if (j < 0) throw new ParseError('crase sem fechamento');
      toks.push({ k: 'name', v: s.slice(i + 1, j) });
      i = j + 1;
      continue;
    }
    if (c === '"') {
      let j = i + 1;
      let v = '';
      for (;;) {
        if (j >= s.length) throw new ParseError('string sem fechamento');
        if (s[j] === '"' && s[j + 1] === '"') { v += '"'; j += 2; continue; }
        if (s[j] === '"') break;
        v += s[j++];
      }
      toks.push({ k: 'str', v });
      i = j + 1;
      continue;
    }
    const op = OPS.find((o) => s.startsWith(o, i));
    if (!op) throw new ParseError(`caractere inesperado: ${c}`);
    toks.push({ k: 'op', v: op });
    i += op.length;
  }
  toks.push({ k: 'eof', v: '' });
  return toks;
}

/** Força de ligação dos operadores binários (maior = liga mais forte). */
const BINARY: Record<string, [number, 'l' | 'r' | 'n']> = {
  ':=': [1, 'r'],
  '->': [2, 'r'],
  or: [3, 'l'], xor: [3, 'l'], implies: [3, 'l'],
  and: [4, 'l'],
  '=': [6, 'n'], '<>': [6, 'n'], '<': [6, 'n'], '<=': [6, 'n'], '>': [6, 'n'], '>=': [6, 'n'],
  '$': [7, 'l'],
  '..': [7, 'n'],
  '+': [8, 'l'], '-': [8, 'l'], union: [8, 'l'], minus: [8, 'l'],
  intersect: [9, 'l'],
  '*': [10, 'l'], '/': [10, 'l'], mod: [10, 'l'], '&*': [10, 'l'],
  '@': [12, 'l'], '@@': [12, 'l'],
  '^': [13, 'r'],
};
export const PREC_NOT = 5;
export const PREC_NEG = 11;
const PREC_POSTFIX = 14;

export function binaryPrec(op: string): number {
  return BINARY[op]?.[0] ?? 0;
}

export function parseGiac(src: string): Node {
  const toks = tokenize(src);
  let p = 0;
  const peek = () => toks[p];
  const next = () => toks[p++];
  const expect = (v: string) => {
    const t = next();
    if (t.v !== v || t.k === 'str') throw new ParseError(`esperava ${v}, veio ${t.v || 'fim'}`);
  };

  function parseSeq(closing: string | null): Node[] {
    const items: Node[] = [];
    if (closing !== null && peek().k === 'op' && peek().v === closing) return items;
    items.push(parseExpr(0));
    while (peek().k === 'op' && peek().v === ',') {
      next();
      items.push(parseExpr(0));
    }
    return items;
  }

  function parsePrefix(): Node {
    const t = next();
    if (t.k === 'num') return { t: 'num', v: t.v };
    if (t.k === 'str') return { t: 'str', v: t.v };
    if (t.k === 'name') return { t: 'name', v: t.v };
    if (t.k === 'op') {
      switch (t.v) {
        case '-': return { t: 'neg', e: parseExpr(PREC_NEG) };
        case '+': return parseExpr(PREC_NEG);
        case 'not': return { t: 'not', e: parseExpr(PREC_NOT) };
        case '(': {
          const items = parseSeq(')');
          expect(')');
          return items.length === 1 ? items[0] : { t: 'seq', items };
        }
        case '[': {
          const items = parseSeq(']');
          expect(']');
          return { t: 'list', items };
        }
        case '{': {
          const items = parseSeq('}');
          expect('}');
          return { t: 'set', items };
        }
      }
    }
    throw new ParseError(`token inesperado: ${t.v || 'fim'}`);
  }

  function parseExpr(minPrec: number): Node {
    let left = parsePrefix();
    for (;;) {
      const t = peek();
      if (t.k !== 'op') break;
      if (t.v === '(' && PREC_POSTFIX >= minPrec) {
        next();
        const args = parseSeq(')');
        expect(')');
        left = { t: 'call', f: left, args };
        continue;
      }
      if (t.v === '[' && PREC_POSTFIX >= minPrec) {
        next();
        const args = parseSeq(']');
        expect(']');
        left = { t: 'index', base: left, args };
        continue;
      }
      if (t.v === '!' && PREC_POSTFIX >= minPrec) {
        next();
        left = { t: 'fact', e: left };
        continue;
      }
      const info = BINARY[t.v];
      if (!info) break;
      const [prec, assoc] = info;
      if (prec < minPrec) break;
      next();
      const right = parseExpr(assoc === 'r' ? prec : prec + 1);
      left = { t: 'bin', op: t.v, l: left, r: right };
    }
    return left;
  }

  const items = parseSeq(null);
  if (peek().k !== 'eof') throw new ParseError(`sobrou: ${peek().v}`);
  return items.length === 1 ? items[0] : { t: 'seq', items };
}
