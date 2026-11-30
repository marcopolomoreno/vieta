/**
 * Resultados dentro de laços e `if`. No Maple (com `printlevel` 1), um `for`, `while` ou `if`
 * terminado em `;` mostra o resultado de cada instrução do corpo, qualquer que seja o
 * terminador dela; um nível só (laço dentro de laço não mostra) e nada ao final. O Giac
 * devolve apenas o último valor.
 *
 * Cada instrução do corpo ganha uma chamada que emite o valor dela:
 *   expr       →  calc_ev := (expr); calc_ev := [calc_ev]; calc_echo("", calc_ev)
 *   x := v     →  x := v; calc_ev := [x]; calc_echo("x", calc_ev)
 *   a[i] := v  →  a[i] := …; calc_ev := [calc_val]; calc_echo(cat("a", string(calc_key)), calc_ev)
 *   f(0) := v  →  calc_remember(…); calc_ev := [calc_val]; calc_echo(cat("f", calc_key), calc_ev)
 * O valor passa por uma variável antes, como no nível de cima: uma equação escrita direto no
 * argumento chegaria sem avaliar. A expressão é atribuída sozinha antes de ir para a lista
 * porque, dentro de `[...]`, o Giac transforma um erro em valor e o laço seguiria. Trabalha
 * sobre o código já traduzido para o Giac.
 */
import { indexedWrite } from './indexed';
import { HELPER_PREFIX as P } from './shims/types';
import { type Token, detokenize, skipBlank, tokenize } from './tokens';

const NAME = String.raw`(?:[A-Za-z_]\w*|\`[^\`]*\`)`;
const SHOWN_TARGET = new RegExp(`^${NAME}(?:(?:\\s*,\\s*${NAME})*|(?:\\s*\\[[^\\[\\]]*\\]){2,})$`);

/** `calc_echo` guarda o valor para o `%` (compat/history.ts) e o emite; NULL não faz nada. */
export const ECHO_DEFINE = `${P}echo := proc(${P}ln, ${P}lv) global ${P}h1;
  if size(${P}lv) > 0 then ${P}hpush(${P}lv, 0); ${P}emit(["show", ${P}ln, ${P}h1]) fi;
  NULL end proc`;

const LOOP_STARTS = new Set(['for', 'from', 'by', 'to', 'while', 'do']);
const OPENERS = new Set(['proc', 'module', 'if', 'do', 'try', 'use']);
const CLOSERS = new Set(['end', 'fi', 'od']);
/** Instruções sem valor a mostrar; as compostas (`if`, laços) são o segundo nível. */
const SILENT = new Set([
  ...LOOP_STARTS,
  'if', 'break', 'next', 'error', 'return', 'local', 'global', 'try', 'quit', 'done', 'stop', 'read', 'save', 'restart',
]);

/**
 * Devolve a instrução com o corpo instrumentado, ou `null` se ela não é um laço nem um `if`
 * (ou não está bem formada: o Giac que reclame do original).
 */
export function echoBody(code: string): string | null {
  const tokens = tokenize(code);
  const start = skipBlank(tokens, 0);
  const first = tokens[start]?.kind === 'name' ? tokens[start].text : '';
  const isIf = first === 'if';
  if (!isIf && !LOOP_STARTS.has(first)) return null;

  /** Intervalos [início, fim) das instruções do corpo (de todos os ramos, no `if`). */
  const statements: [number, number][] = [];
  let depth = 0; // blocos abertos dentro do corpo
  let parens = 0;
  let from = -1; // começo da instrução atual; -1 = no cabeçalho ou numa condição
  let closed = false;
  for (let i = isIf || first === 'do' ? start : start + 1; i < tokens.length; i++) {
    const t = tokens[i];
    const word = t.kind === 'name' ? t.text : '';
    const top = depth === 0 && parens === 0;
    if (t.kind === 'op') {
      if ('([{'.includes(t.text)) parens++;
      else if (')]}'.includes(t.text)) parens--;
      else if ((t.text === ';' || t.text === ':') && top && from >= 0) {
        statements.push([from, i]);
        from = i + 1;
      }
      continue;
    }
    if (word === '') continue;
    // a palavra que abre o corpo: `do` no laço, `then` no if (e depois de cada elif)
    if (top && from < 0 && word === (isIf ? 'then' : 'do')) {
      from = i + 1;
      continue;
    }
    if (top && isIf && from >= 0 && (word === 'elif' || word === 'else')) {
      statements.push([from, i]);
      from = word === 'else' ? i + 1 : -1;
      continue;
    }
    if (isIf && i === start) continue;
    if (CLOSERS.has(word)) {
      if (depth === 0) {
        if (from >= 0) statements.push([from, i]);
        closed = true;
        break;
      }
      depth--;
      if (word === 'end') {
        const q = skipBlank(tokens, i + 1);
        if (tokens[q]?.kind === 'name' && OPENERS.has(tokens[q].text)) i = q;
      }
    } else if (OPENERS.has(word) && (from >= 0 || depth > 0 || word !== 'do')) {
      depth++;
    }
  }
  if (!closed) return null;

  let out = '';
  let done = 0;
  for (const [a, b] of statements) {
    const echoed = withEcho(tokens.slice(a, b));
    if (echoed === null) continue;
    out += detokenize(tokens.slice(done, a)) + echoed;
    done = b;
  }
  return out + detokenize(tokens.slice(done));
}

/** A instrução seguida da chamada que mostra o valor dela; `null` se não há o que mostrar. */
function withEcho(tokens: readonly Token[]): string | null {
  const start = skipBlank(tokens, 0);
  if (start >= tokens.length || (tokens[start].kind === 'name' && SILENT.has(tokens[start].text))) return null;
  const text = detokenize(tokens);
  const lead = /^\s*/.exec(text)![0];
  const trail = /\s*$/.exec(text)![0];
  const code = text.trim();
  const echo = (name: string, value: string) => `${P}ev := [${value}]; ${P}echo(${name}, ${P}ev)`;
  /** `x := …` já feito (ou o valor de uma expressão): mostra `value` à esquerda de `name :=`. */
  const after = (statement: string, name: string, value: string) => `${lead}${statement}; ${echo(name, value)}${trail}`;
  const quote = (s: string) => `"${s.replace(/"/g, '""')}"`;

  const write = indexedWrite(code);
  // `calc_key`: o índice calculado ou, numa tabela de lembrança, os argumentos já entre parênteses
  const key = write?.call ? `${P}key` : `string(${P}key)`;
  if (write?.byKey) return after(code, `cat(${quote(write.name)}, ${key})`, `${P}val`);

  const assign = topLevelAssign(tokens);
  if (assign < 0) return after(`${P}ev := (${code})`, '""', `${P}ev`);
  // um nome, vários (`a, b := 1, 2`) ou `A[i][j]`; `f(x) := …` não mostra
  const target = detokenize(tokens.slice(start, assign)).trim();
  return SHOWN_TARGET.test(target) ? after(code, quote(target), target) : null;
}

/** Índice do `:=` da própria instrução (fora de parênteses e de blocos como `proc`); -1 se não há. */
function topLevelAssign(tokens: readonly Token[]): number {
  let depth = 0;
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.kind === 'op') {
      if ('([{'.includes(t.text)) depth++;
      else if (')]}'.includes(t.text)) depth--;
      else if (t.text === ':=' && depth === 0) return i;
    } else if (t.kind === 'name' && OPENERS.has(t.text)) return -1; // o `:=` de dentro não conta
  }
  return -1;
}
