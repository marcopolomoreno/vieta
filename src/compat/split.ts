/**
 * Separa a entrada de um grupo de execução em instruções Maple.
 *
 * Regras (as mesmas do Maple clássico):
 * - `;` mostra o resultado, `:` suprime; ambos só contam fora de parênteses, colchetes,
 *   chaves, strings, nomes entre crases e blocos `proc…end`, `if…fi`, `do…od` etc.
 * - `:=` e `::` não terminam instrução.
 * - `#` inicia comentário até o fim da linha (removido do código).
 * - `?nome` no começo de uma instrução é um pedido de ajuda até o fim da linha (terminador `;`).
 * - Texto final sem terminador vira instrução com `terminator: null`
 *   (o Maple 6 responde "Warning, premature end of input").
 */

export type Terminator = ';' | ':';

export interface Statement {
  /** Código sem o terminador e sem comentários, aparado. */
  code: string;
  terminator: Terminator | null;
}

const OPENERS = new Set(['proc', 'module', 'if', 'do', 'try', 'use']);
const CLOSERS = new Set(['end', 'fi', 'od']);
/** Palavra que pode seguir `end` (`end if`, `end proc`…) sem abrir bloco novo. */
const END_QUALIFIERS = new Set(['proc', 'module', 'if', 'do', 'try', 'use']);

const isIdStart = (c: string) => /[A-Za-z_]/.test(c);
const isIdChar = (c: string) => /[A-Za-z0-9_]/.test(c);

export function splitStatements(src: string): Statement[] {
  const out: Statement[] = [];
  let buf = '';
  let parens = 0;
  let blocks = 0;
  let skipNextQualifier = false;
  let i = 0;

  const push = (terminator: Terminator | null) => {
    const code = buf.trim();
    if (code !== '' || terminator !== null) out.push({ code, terminator });
    buf = '';
    skipNextQualifier = false;
  };

  while (i < src.length) {
    const c = src[i];

    // `?nome` no começo de uma instrução é ajuda: vai até o fim da linha (ou até o `;`) e não
    // precisa de terminador, como no Maple
    if (c === '?' && parens === 0 && blocks === 0 && buf.trim() === '') {
      let j = src.indexOf('\n', i);
      if (j === -1) j = src.length;
      buf = '';
      out.push({ code: src.slice(i, j).replace(/[;:\s]+$/, ''), terminator: ';' });
      i = j;
      continue;
    }

    // strings "..." (com \" e "" como escapes)
    if (c === '"') {
      let j = i + 1;
      while (j < src.length) {
        if (src[j] === '\\') j += 2;
        else if (src[j] === '"' && src[j + 1] === '"') j += 2;
        else if (src[j] === '"') break;
        else j++;
      }
      buf += src.slice(i, j + 1);
      i = j + 1;
      continue;
    }

    // nomes entre crases `...`
    if (c === '`') {
      const j = src.indexOf('`', i + 1);
      const end = j === -1 ? src.length : j + 1;
      buf += src.slice(i, end);
      i = end;
      continue;
    }

    // comentário até o fim da linha
    if (c === '#') {
      const j = src.indexOf('\n', i);
      i = j === -1 ? src.length : j;
      continue;
    }

    if (isIdStart(c)) {
      let j = i + 1;
      while (j < src.length && isIdChar(src[j])) j++;
      const word = src.slice(i, j);
      if (skipNextQualifier && END_QUALIFIERS.has(word)) {
        skipNextQualifier = false;
      } else if (OPENERS.has(word)) {
        blocks++;
        skipNextQualifier = false;
      } else if (CLOSERS.has(word)) {
        blocks = Math.max(0, blocks - 1);
        skipNextQualifier = word === 'end';
      } else {
        skipNextQualifier = false;
      }
      buf += word;
      i = j;
      continue;
    }

    if (c === '(' || c === '[' || c === '{') parens++;
    else if (c === ')' || c === ']' || c === '}') parens = Math.max(0, parens - 1);

    if ((c === ';' || c === ':') && parens === 0 && blocks === 0) {
      const next = src[i + 1];
      const prev = src[i - 1];
      const partOfOperator = c === ':' && (next === '=' || next === ':' || prev === ':');
      if (!partOfOperator) {
        push(c);
        i++;
        continue;
      }
    }

    // `end` seguido de outro símbolo (não de palavra) não tem qualificador
    if (!/\s/.test(c)) skipNextQualifier = false;
    buf += c;
    i++;
  }

  if (buf.trim() !== '') push(null);
  return out;
}
