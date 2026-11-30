/**
 * Formas de laço do Maple que o Giac não entende:
 *   to n do …            →  for calc_loop1 to n do …   (também `from a to b`, `by s to b`)
 *   do … od              →  for calc_loop1 do … od   (com `while true` o Giac exibe `repeat`)
 *   for k to n while c do …  →  for k to n do if not (c) then break fi; …   (idem com `in`)
 * O contador escondido de um laço dentro de procedimento é declarado local nele: global, uma
 * chamada recursiva mexeria no laço de quem chamou. O pós-processador desfaz o contador nos
 * procedimentos exibidos.
 */
import { HELPER_PREFIX } from './shims/types';
import { type Token, detokenize, matchGroup, skipBlank, tokenize } from './tokens';

export const LOOP_COUNTER = `${HELPER_PREFIX}loop`;

interface Header {
  /** Primeiro token do cabeçalho. */
  start: number;
  /** Parênteses abertos onde ele começou: um `proc` dentro do cabeçalho tem os seus laços. */
  depth: number;
  hasFor: boolean;
  /** Tem `from`, `by` ou `to`: sem `for`, precisa de um contador. */
  counted: boolean;
  /** Tem `to` ou `in`, que no Giac não combinam com `while`. */
  ranged: boolean;
  whileAt?: number;
}

/** Declarações que podem vir entre `proc(...)` e o corpo. */
const DECLARATIONS = new Set(['local', 'global', 'option', 'options', 'description']);

export function rewriteLoops(tokens: readonly Token[]): Token[] {
  if (!tokens.some((t) => t.kind === 'name' && t.text === 'do')) return [...tokens];

  /** Trocas e acréscimos, pelo índice do token original. */
  const replaced = new Map<number, string>();
  const before = new Map<number, string>();
  const after = new Map<number, string>();
  const headers: Header[] = [];
  /** Blocos abertos; os de `proc` guardam os contadores que ele precisa declarar. */
  const blocks: ({ proc: number; counters: string[] } | null)[] = [];
  let parens = 0;
  let loops = 0;

  /** Um contador novo, local ao `proc` em volta, se houver. */
  const counter = (): string => {
    const name = `${LOOP_COUNTER}${++loops}`;
    [...blocks].reverse().find((b) => b !== null)?.counters.push(name);
    return name;
  };
  const close = () => {
    const block = blocks.pop();
    if (block && block.counters.length > 0) declare(tokens, block.proc, block.counters, after);
  };

  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.kind === 'op') {
      if ('([{'.includes(t.text)) parens++;
      else if (')]}'.includes(t.text)) parens--;
      continue;
    }
    if (t.kind !== 'name') continue;
    const top = headers[headers.length - 1];
    const header = top && top.depth === parens ? top : undefined;
    switch (t.text) {
      case 'end': {
        close();
        // `end do`, `end if`: o qualificador não abre nada
        const q = skipBlank(tokens, i + 1);
        if (/^(proc|module|if|do|try|use)$/.test(tokens[q]?.text ?? '')) i = q;
        break;
      }
      case 'fi':
      case 'od':
        close();
        break;
      case 'proc':
      case 'module':
        blocks.push({ proc: i, counters: [] });
        break;
      case 'if':
      case 'try':
      case 'use':
        blocks.push(null);
        break;
      case 'for':
      case 'from':
      case 'by':
      case 'to':
      case 'while':
      case 'in': {
        let h = header;
        if (!h) {
          if (t.text === 'in') break; // `x in S` fora de um laço
          h = { start: i, depth: parens, hasFor: t.text === 'for', counted: false, ranged: false };
          headers.push(h);
        }
        if (t.text === 'from' || t.text === 'by' || t.text === 'to') h.counted = true;
        if (t.text === 'to' || t.text === 'in') h.ranged = true;
        if (t.text === 'while') h.whileAt = i;
        break;
      }
      case 'do': {
        if (!header) before.set(i, `for ${counter()} `);
        else {
          headers.pop();
          if (!header.hasFor && header.counted) before.set(header.start, `for ${counter()} `);
          if (header.whileAt !== undefined && header.ranged) {
            const condition = detokenize(tokens.slice(header.whileAt + 1, i)).trim();
            for (let j = header.whileAt; j < i; j++) replaced.set(j, '');
            after.set(i, ` if not (${condition}) then break fi;`);
          }
        }
        blocks.push(null);
        break;
      }
    }
  }

  return tokens.flatMap((t, i) => {
    const text = `${before.get(i) ?? ''}${replaced.get(i) ?? t.text}${after.get(i) ?? ''}`;
    if (text === t.text) return [t];
    return tokenize(text);
  });
}

/** Declara os contadores como locais do `proc` que começa em `at`. */
function declare(tokens: readonly Token[], at: number, counters: string[], after: Map<number, string>): void {
  const open = skipBlank(tokens, at + 1);
  const params = tokens[open]?.text === '(' ? matchGroup(tokens, open) : null;
  if (!params) return;
  let i = skipBlank(tokens, params.close + 1);
  while (DECLARATIONS.has(tokens[i]?.text ?? '')) {
    if (tokens[i].text === 'local') {
      after.set(i, ` ${counters.join(', ')},`);
      return;
    }
    while (i < tokens.length && tokens[i].text !== ';' && tokens[i].text !== ':') i++;
    i = skipBlank(tokens, i + 1);
  }
  after.set(params.close, ` local ${counters.join(', ')};`);
}
