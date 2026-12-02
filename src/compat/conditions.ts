/**
 * Condição que começa com parêntese e continua depois dele: o Giac não lê
 *   if (i mod 2)=0 then …        ("Syntax error, `then` unexpected")
 * mas lê `if ((i mod 2)=0) then …`. A condição inteira de `if`, `elif` e `while` ganha um par
 * de parênteses quando o primeiro grupo não vai até o `then`/`do`.
 */
import { type Token, matchGroup, skipBlank } from './tokens';

export function parenthesizeConditions(tokens: readonly Token[]): Token[] {
  const opens = new Map<number, true>();
  const closes = new Map<number, true>();
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.kind !== 'name' || (t.text !== 'if' && t.text !== 'elif' && t.text !== 'while')) continue;
    const first = skipBlank(tokens, i + 1);
    if (tokens[first]?.text !== '(') continue;
    const end = t.text === 'while' ? 'do' : 'then';
    // fim da condição: o `then`/`do` fora de qualquer parêntese
    let depth = 0;
    let stop = -1;
    for (let j = first; j < tokens.length; j++) {
      const u = tokens[j];
      if (u.kind === 'op') {
        if ('([{'.includes(u.text)) depth++;
        else if (')]}'.includes(u.text)) depth--;
      } else if (depth === 0 && u.kind === 'name' && u.text === end) {
        stop = j;
        break;
      }
    }
    if (stop < 0) continue;
    const g = matchGroup(tokens, first);
    if (!g || skipBlank(tokens, g.close + 1) === stop) continue;
    opens.set(first, true);
    let last = stop - 1;
    while (last > first && (tokens[last].kind === 'space' || tokens[last].kind === 'comment')) last--;
    closes.set(last, true);
  }
  if (opens.size === 0) return [...tokens];
  const out: Token[] = [];
  tokens.forEach((t, i) => {
    if (opens.has(i)) out.push({ kind: 'op', text: '(' });
    out.push(t);
    if (closes.has(i)) out.push({ kind: 'op', text: ')' });
  });
  return out;
}
