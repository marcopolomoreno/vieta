/**
 * `expressão assuming hipóteses`: as hipóteses valem só enquanto a instrução é calculada. O Giac
 * não tem a forma, então o engine põe as hipóteses antes, calcula a expressão e depois devolve
 * cada nome ao que era (`enter` e `leave` são comandos para o nível de cima: dentro de um `proc`
 * o `purge` do Giac não tira a hipótese).
 */
import { factsOf } from './shims/assume';
import { HELPER_PREFIX as P } from './shims/types';
import { type Token, detokenize, skipBlank, tokenize } from './tokens';

export interface Assuming {
  /** A instrução sem o `assuming`. */
  code: string;
  enter: string[];
  leave: string[];
}

const OPENERS = new Set(['proc', 'module', 'if', 'do', 'try', 'use']);
const CLOSERS = new Set(['end', 'fi', 'od']);
/** Palavras e constantes que não são nomes a que `assuming positive` se aplique. */
const NOT_NAMES = new Set([
  'Pi', 'I', 'infinity', 'true', 'false', 'FAIL', 'NULL', 'and', 'or', 'not', 'in', 'mod', 'union', 'minus', 'intersect',
]);

/** `null` sem `assuming`; um erro se não conhecemos as hipóteses. `translate` é o pré-processador. */
export function splitAssuming(statement: string, translate: (code: string) => string): Assuming | { error: string } | null {
  if (!statement.includes('assuming')) return null;
  const tokens = tokenize(statement);
  const at = topLevel(tokens, 'assuming');
  if (at === null) {
    // dentro de um laço ou procedimento o Giac leria outra coisa, sem avisar
    const nested = tokens.some((t) => t.kind === 'name' && t.text === 'assuming');
    return nested ? { error: 'Error, (in assuming) only supported at the top level of a statement' } : null;
  }
  const code = detokenize(tokens.slice(0, at)).trim();
  const clause = tokens.slice(at + 1);
  const error = { error: 'Error, (in assuming) unsupported property' };
  if (code === '' || skipBlank(clause, 0) >= clause.length) return error;
  // `a>0, b>0` e `a>0 and b>0`
  let parts = split(clause);
  // um tipo sozinho (`assuming positive`) vale para todos os nomes da expressão
  if (parts.length === 1 && /^[A-Za-z]\w*$|^RealRange\s*\(/.test(parts[0])) parts = freeNames(code).map((n) => `${n}::${parts[0]}`);
  const facts = factsOf(parts.map((p) => translate(p)));
  if (!facts || facts.length === 0 || facts.some((f) => f.name === null)) return error;
  const names = [...new Set(facts.map((f) => f.name!))];
  const saved = (k: number) => `${P}as${k}`;
  return {
    code,
    enter: [
      // o que cada nome era: livre (talvez já com hipóteses) ou com valor, que não se toca
      ...names.map((n, k) => `${saved(k)} := [type(${n}) == DOM_IDENT, about(${n})]`),
      // o additionally do Giac recusa um tipo (`n,integer`) num nome sem hipótese
      ...facts.map(({ name, fact }) => {
        const add = `ifte(contains(string(about(${name})), "assume[") > 0, additionally(${fact}), assume(${fact}))`;
        return `ifte(type(${name}) == DOM_IDENT, ${add}, 0)`;
      }),
    ],
    leave: names.flatMap((n, k) => [
      `if ${saved(k)}[1] then purge(${n}) fi`,
      `if ${saved(k)}[1] then if contains(string(${saved(k)}[2]), "assume[") > 0 then ${n} := ${saved(k)}[2] fi fi`,
    ]),
  };
}

/** Índice de `word` fora de parênteses e de blocos como `proc`. */
function topLevel(tokens: readonly Token[], word: string): number | null {
  let depth = 0;
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.text === '(' || t.text === '[' || t.text === '{' || (t.kind === 'name' && OPENERS.has(t.text))) depth++;
    else if (t.text === ')' || t.text === ']' || t.text === '}') depth--;
    else if (t.kind === 'name' && CLOSERS.has(t.text)) {
      depth--;
      const q = skipBlank(tokens, i + 1);
      if (t.text === 'end' && OPENERS.has(tokens[q]?.text ?? '')) i = q;
    } else if (t.kind === 'name' && t.text === word && depth === 0) return i;
  }
  return null;
}

/** As hipóteses separadas por vírgula ou `and`, fora de parênteses. */
function split(tokens: readonly Token[]): string[] {
  const parts: Token[][] = [[]];
  let depth = 0;
  for (const t of tokens) {
    if (t.text === '(' || t.text === '[' || t.text === '{') depth++;
    else if (t.text === ')' || t.text === ']' || t.text === '}') depth--;
    if (depth === 0 && (t.text === ',' || t.text === 'and')) parts.push([]);
    else parts[parts.length - 1].push(t);
  }
  return parts.map((p) => detokenize(p).trim()).filter((p) => p !== '');
}

/** Nomes da expressão que não são chamados, o alvo de uma atribuição nem constantes. */
function freeNames(code: string): string[] {
  const tokens = tokenize(code);
  const names = tokens.flatMap((t, i) => {
    const next = tokens[skipBlank(tokens, i + 1)]?.text;
    return t.kind === 'name' && !NOT_NAMES.has(t.text) && next !== '(' && next !== ':=' ? [t.text] : [];
  });
  return [...new Set(names)];
}
