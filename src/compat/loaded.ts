/**
 * Nomes que só valem depois de `with(pacote)` (`Shim.loaded`; hoje, os do orthopoly). Só as
 * chamadas são traduzidas: sozinho, `T` ou `H` segue sendo um símbolo do usuário, como no Maple,
 * onde o procedimento do pacote avalia para o próprio nome. No Giac, atribuir o procedimento à
 * letra faria `m*H` mostrar o código dele.
 */
import { type Token, matchGroup, skipBlank, tokenize } from './tokens';

/** Nome do Maple → nome no Giac. */
export type LoadedNames = ReadonlyMap<string, string>;

/**
 * Nomes que a instrução declara num `proc` (parâmetro, local, global) ou como parâmetro de
 * seta: nela, essas letras são do usuário.
 */
export function declaredNames(tokens: readonly Token[]): Set<string> {
  const out = new Set<string>();
  const add = (from: number, to: number) => {
    for (const t of tokens.slice(from, to)) if (t.kind === 'name') out.add(t.text);
  };
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.text === 'proc') {
      const open = skipBlank(tokens, i + 1);
      const params = tokens[open]?.text === '(' ? matchGroup(tokens, open) : null;
      if (params) add(open, params.close);
    } else if (t.text === 'local' || t.text === 'global') {
      let end = i + 1;
      while (end < tokens.length && tokens[end].text !== ';' && tokens[end].text !== ':') end++;
      add(i + 1, end);
    } else if (t.text === '->') {
      const j = previous(tokens, i);
      if (tokens[j]?.kind === 'name') out.add(tokens[j].text);
      else if (tokens[j]?.text === ')') add(opening(tokens, j), j);
    }
  }
  return out;
}

/**
 * Nomes que a instrução redefine (`T := …`, `a, T := …`, `T(x) := …`): dali em diante a letra
 * deixa de ser a do pacote. `call` marca a definição de função, que vale já na própria instrução.
 */
export function assignedNames(code: string): { name: string; call: boolean }[] {
  const tokens = tokenize(code);
  const declared = declaredNames(tokens);
  const out: { name: string; call: boolean }[] = [];
  tokens.forEach((t, i) => {
    if (t.text !== ':=') return;
    let j = previous(tokens, i);
    for (;;) {
      const call = tokens[j]?.text === ')';
      if (call) j = previous(tokens, opening(tokens, j));
      if (tokens[j]?.kind !== 'name') return;
      if (!declared.has(tokens[j].text)) out.push({ name: tokens[j].text, call });
      const comma = previous(tokens, j);
      if (tokens[comma]?.text !== ',') return;
      j = previous(tokens, comma);
    }
  });
  return out;
}

/** Índice do token anterior a `i` que não é espaço nem comentário; -1 se não há. */
function previous(tokens: readonly Token[], i: number): number {
  let j = i - 1;
  while (j >= 0 && (tokens[j].kind === 'space' || tokens[j].kind === 'comment')) j--;
  return j;
}

/** Índice do `(` que fecha em `close`; -1 se não há. */
function opening(tokens: readonly Token[], close: number): number {
  let depth = 0;
  for (let j = close; j >= 0; j--) {
    if (tokens[j].text === ')') depth++;
    else if (tokens[j].text === '(' && --depth === 0) return j;
  }
  return -1;
}
