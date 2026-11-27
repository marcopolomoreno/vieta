/**
 * Tokenizador da linguagem do Maple, só o bastante para reescrever código com segurança:
 * nomes, números, strings, nomes entre crases, comentários e operadores. Juntar os textos
 * dos tokens devolve a entrada exata (nada se perde, nem espaços nem comentários).
 */

export type TokenKind =
  | 'name' // x, Gamma, a_1
  | 'qname' // `nome com espaço`
  | 'num' // 12, 1.5, .5, 2e-3
  | 'str' // "texto"
  | 'comment' // # até o fim da linha
  | 'space'
  | 'op'; // operadores e pontuação, inclusive ' (aspas de não-avaliação)

export interface Token {
  kind: TokenKind;
  text: string;
}

/** Operadores de mais de um caractere, do mais longo para o mais curto. */
const MULTI = [':=', '..', '->', '<=', '>=', '<>', '::', '||', ':-', '**', '&*'];

export function tokenize(src: string): Token[] {
  const out: Token[] = [];
  let i = 0;
  const n = src.length;
  while (i < n) {
    const c = src[i];
    const start = i;
    if (/\s/.test(c)) {
      while (i < n && /\s/.test(src[i])) i++;
      out.push({ kind: 'space', text: src.slice(start, i) });
    } else if (c === '#') {
      while (i < n && src[i] !== '\n') i++;
      out.push({ kind: 'comment', text: src.slice(start, i) });
    } else if (c === '"') {
      i++;
      while (i < n) {
        if (src[i] === '\\') i += 2;
        else if (src[i] === '"' && src[i + 1] === '"') i += 2; // "" dentro da string
        else if (src[i] === '"') { i++; break; }
        else i++;
      }
      out.push({ kind: 'str', text: src.slice(start, Math.min(i, n)) });
    } else if (c === '`') {
      i++;
      while (i < n && src[i] !== '`') i++;
      i = Math.min(i + 1, n);
      out.push({ kind: 'qname', text: src.slice(start, i) });
    } else if (/[A-Za-z_~]/.test(c)) {
      while (i < n && /[A-Za-z0-9_~]/.test(src[i])) i++;
      out.push({ kind: 'name', text: src.slice(start, i) });
    } else if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(src[i + 1] ?? '') && src[i - 1] !== '.')) {
      const m = /^(?:\d+(?:\.(?!\.)\d*)?|\.\d+)(?:[eE][+-]?\d+)?/.exec(src.slice(i))!;
      i += m[0].length;
      out.push({ kind: 'num', text: m[0] });
    } else {
      const multi = MULTI.find((m) => src.startsWith(m, i));
      i += multi ? multi.length : 1;
      out.push({ kind: 'op', text: src.slice(start, i) });
    }
  }
  return out;
}

export const detokenize = (tokens: readonly Token[]): string => tokens.map((t) => t.text).join('');

/** Índice do próximo token que não é espaço nem comentário, a partir de `i` (inclusive). */
export function skipBlank(tokens: readonly Token[], i: number): number {
  while (i < tokens.length && (tokens[i].kind === 'space' || tokens[i].kind === 'comment')) i++;
  return i;
}

const OPEN: Record<string, string> = { '(': ')', '[': ']', '{': '}' };

/**
 * Dado `open` apontando para `(`, `[` ou `{`, devolve o índice do fechamento correspondente
 * e os intervalos [início, fim) de cada argumento separado por vírgula no nível de cima.
 * `null` se não fecha.
 */
export function matchGroup(tokens: readonly Token[], open: number): { close: number; args: [number, number][] } | null {
  const closer = OPEN[tokens[open]?.text];
  if (!closer) return null;
  const stack = [closer];
  const args: [number, number][] = [];
  let argStart = open + 1;
  for (let i = open + 1; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.kind !== 'op') continue;
    if (OPEN[t.text]) stack.push(OPEN[t.text]);
    else if (t.text === stack[stack.length - 1]) {
      stack.pop();
      if (stack.length === 0) {
        args.push([argStart, i]);
        return { close: i, args };
      }
    } else if (t.text === ',' && stack.length === 1) {
      args.push([argStart, i]);
      argStart = i + 1;
    }
  }
  return null;
}

/**
 * Elementos de um conjunto ou lista em texto: `{a, f(b,c)}` → ['a', 'f(b,c)'].
 * Texto que não é `{...}`/`[...]` vira um elemento só.
 */
export function listItems(text: string): string[] {
  const tokens = tokenize(text);
  const open = skipBlank(tokens, 0);
  if (tokens[open]?.text === '{' || tokens[open]?.text === '[') {
    const g = matchGroup(tokens, open);
    if (g && skipBlank(tokens, g.close + 1) >= tokens.length) {
      return g.args.map(([a, b]) => detokenize(tokens.slice(a, b)).trim()).filter((s) => s !== '');
    }
  }
  return [text.trim()];
}
