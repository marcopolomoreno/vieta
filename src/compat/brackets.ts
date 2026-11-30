/**
 * Confere parênteses, colchetes e chaves de uma instrução antes de ela ir ao Giac, que fecha
 * sozinho o que falta (e calcula outra expressão) ou aponta um `;` inesperado. Strings, nomes
 * entre crases e comentários não contam.
 */
import { tokenize } from './tokens';

const CLOSER: Record<string, string> = { '(': ')', '[': ']', '{': '}' };

/** `2 ) e 1 ]` → "2 `)` and 1 `]`", na ordem em que cada fechamento apareceu. */
function count(closers: string[], extra = ''): string {
  const total = new Map<string, number>();
  for (const c of closers) total.set(c, (total.get(c) ?? 0) + 1);
  return [...total].map(([c, n]) => `${n} ${extra}\`${c}\``).join(' and ');
}

/** A mensagem de erro de sintaxe, ou `null` se tudo abre e fecha. */
export function bracketError(code: string): string | null {
  const open: string[] = []; // fechamentos esperados, o próximo no fim
  const extra: string[] = [];
  for (const { kind, text } of tokenize(code)) {
    if (kind !== 'op') continue;
    if (CLOSER[text]) open.push(CLOSER[text]);
    else if (text === ')' || text === ']' || text === '}') {
      const expected = open[open.length - 1];
      if (expected === text) open.pop();
      else if (expected === undefined) extra.push(text);
      // fora de ordem: contar o que falta e o que sobra confundiria
      else return `Syntax error, \`${text}\` unexpected, expecting \`${expected}\``;
    }
  }
  const parts: string[] = [];
  if (open.length > 0) parts.push(`missing ${count(open.reverse())}`);
  if (extra.length > 0) parts.push(count(extra, 'extra '));
  return parts.length > 0 ? `Syntax error, ${parts.join(' and ')}` : null;
}
