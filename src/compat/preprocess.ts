/**
 * Pré-processador: traduz uma instrução Maple para o Giac segundo a tabela de shims.
 * Trabalha sobre tokens, então strings, comentários e nomes entre crases ficam intactos, e
 * as trocas valem também dentro de laços e procedimentos.
 */
import { type LoadedNames, declaredNames } from './loaded';
import { parenthesizeConditions } from './conditions';
import { rewriteLoops } from './loops';
import { rewriteMemo } from './memo';
import { MAPLE_PACKAGES } from './maple-names';
import { type Shim, SHIM_INDEX, type ShimIndex } from './shims';
import { type Token, detokenize, matchGroup, skipBlank, tokenize } from './tokens';

/** `loaded`: os nomes que um `with` anterior ligou (ver `loaded.ts`). */
export function preprocess(code: string, index: ShimIndex = SHIM_INDEX, loaded: LoadedNames = new Map()): string {
  const tokens = rewriteMemo(rewriteLoops(splitQuotedSequences(spaceAfterQuotes(parenthesizeConditions(untilde(tokenize(code)))))));
  const visible = new Map(loaded);
  if (visible.size > 0) for (const name of declaredNames(tokens)) visible.delete(name);
  return rewrite(tokens, 0, tokens.length, index, visible);
}

/**
 * `a~` é como o Maple mostra um nome que tem hipóteses (`assume(a>0)`) e vale a mesma variável
 * `a`: o til sai antes de a instrução ir ao Giac, que o leria como parte de outro nome.
 */
function untilde(tokens: Token[]): Token[] {
  return tokens.map((t) => (t.kind === 'name' && /[^~]~+$/.test(t.text) ? { ...t, text: t.text.replace(/~+$/, '') } : t));
}

/**
 * Atribuição no nível de cima: o Maple avalia o lado direito por completo na hora
 * (`c := a+1` guarda o número), e o caseval do Giac avalia um nível só. Vira
 * `c := eval(a+1)`. Ficam de fora procedimentos, setas e aspas (`x := 'x'` desatribui).
 */
export function evalAssignedValue(code: string): string {
  const tokens = tokenize(code);
  let i = skipBlank(tokens, 0);
  if (tokens[i]?.kind !== 'name') return code;
  i = skipBlank(tokens, i + 1);
  if (tokens[i]?.text === '[') {
    const g = matchGroup(tokens, i);
    if (!g) return code;
    i = skipBlank(tokens, g.close + 1);
  }
  if (tokens[i]?.text !== ':=') return code;
  const start = skipBlank(tokens, i + 1);
  const first = tokens[start];
  if (!first || first.text === "'" || first.text === 'proc' || first.text === 'module') return code;
  // seta no nível de cima (x -> ...): função, não avaliar o corpo
  let depth = 0;
  for (let j = start; j < tokens.length; j++) {
    const t = tokens[j];
    if (t.kind !== 'op') continue;
    if ('([{'.includes(t.text)) depth++;
    else if (')]}'.includes(t.text)) depth--;
    else if (t.text === '->' && depth === 0) return code;
  }
  return `${detokenize(tokens.slice(0, start))}eval(${detokenize(tokens.slice(start)).trimEnd()})`;
}

/**
 * `'x'+'y'` junto é, para o Giac, o operador entre aspas `'+'` (erro de sintaxe): ganha um
 * espaço depois da aspa que fecha.
 */
function spaceAfterQuotes(tokens: Token[]): Token[] {
  const closes = (t: Token | undefined) => !!t && (t.kind === 'name' || t.kind === 'num' || t.text === ')' || t.text === ']');
  return tokens.flatMap((t, i) => {
    const next = tokens[i + 1];
    const quoted = t.text === "'" && closes(tokens[i - 1]) && next?.kind === 'op' && tokens[i + 2]?.text === "'";
    return quoted && !"'),]}".includes(next.text) ? [t, { kind: 'space', text: ' ' } satisfies Token] : [t];
  });
}

/**
 * `'a,b'` é a sequência não avaliada `'a','b'` no Maple (comum em índices: `rho['11,dc']`);
 * o Giac lê como uma expressão só (`11+dc`). Reaspas cada elemento.
 */
function splitQuotedSequences(tokens: Token[]): Token[] {
  const out: Token[] = [];
  // aspas que fecham um par já visto: não abrem outro (em `'u', 'v'` a vírgula fica fora)
  const closers = new Set<number>();
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.text !== "'" || t.kind !== 'op' || closers.has(i)) {
      out.push(t);
      continue;
    }
    // procura a aspa de fechamento no mesmo nível de parênteses, anotando as vírgulas
    let depth = 0;
    const commas: number[] = [];
    let close = -1;
    for (let j = i + 1; j < tokens.length; j++) {
      const u = tokens[j];
      if (u.kind !== 'op') continue;
      if ('([{'.includes(u.text)) depth++;
      else if (')]}'.includes(u.text)) depth--;
      else if (u.text === "'" && depth === 0) { close = j; break; }
      else if (u.text === ',' && depth === 0) commas.push(j);
      if (depth < 0) break;
    }
    if (close < 0 || commas.length === 0) {
      // `''x''`: duas aspas seguidas são não-avaliação dupla, não um par vazio
      if (close > i + 1) closers.add(close);
      out.push(t);
      continue;
    }
    const quote: Token = { kind: 'op', text: "'" };
    out.push(t);
    for (let j = i + 1; j < close; j++) {
      if (commas.includes(j)) out.push(quote, tokens[j], quote);
      else out.push(tokens[j]);
    }
    out.push(tokens[close]);
    i = close;
  }
  return out;
}

function rewrite(tokens: readonly Token[], from: number, to: number, index: ShimIndex, visible: LoadedNames): string {
  let out = '';
  for (let i = from; i < to; i++) {
    const t = tokens[i];
    // nomes entre crases só quando estão na tabela com as crases (`if`)
    if (t.kind !== 'name' && !(t.kind === 'qname' && index.byMaple.has(t.text))) {
      out += t.text;
      continue;
    }
    // student[trapezoid](...) ou linalg[det](...): chamada qualificada pelo pacote
    let name = t.text;
    let end = i;
    const q = qualified(tokens, i);
    const exported = q && index.loaded.get(`${name}[${q.name}]`);
    if (exported) {
      out += exported;
      i = q.end;
      continue;
    }
    const call = visible.get(name);
    if (call && isCall(tokens, i)) {
      out += call;
      continue;
    }
    if (q && index.byMaple.has(q.name)) [name, end] = [q.name, q.end];

    // evalf[n](x): o índice é o número de dígitos
    const digits = name === 'evalf' ? evalfDigits(tokens, end) : null;
    if (digits) {
      const args = digits.args.map(([a, b]) => rewrite(tokens, a, b, index, visible));
      const n = rewrite(tokens, digits.n[0], digits.n[1], index, visible);
      out += index.byMaple.get('evalf')!.call!([args[0], n, ...args.slice(1)]) ?? '';
      i = digits.close;
      continue;
    }

    const shim = index.byMaple.get(name);
    if (!shim) {
      out += t.text;
      continue;
    }
    const open = skipBlank(tokens, end + 1);
    // comando sem parênteses dentro de um laço: `read "a.m"`
    if (shim.command && tokens[open]?.kind === 'str') {
      out += `${shim.giac ?? name}(${tokens[open].text})`;
      i = open;
      continue;
    }
    const group = shim.call && tokens[open]?.text === '(' ? matchGroup(tokens, open) : null;
    if (group) {
      const blank = group.args.length === 1 && skipBlank(tokens, group.args[0][0]) >= group.args[0][1];
      const args = blank ? [] : group.args.map(([a, b]) => rewrite(tokens, a, b, index, visible));
      out += shim.call!(args) ?? `${shim.giac ?? name}(${args.join(',')})`;
      i = group.close;
    } else {
      out += shim.giac ?? name;
      i = end;
    }
  }
  return out;
}

/** `evalf[n](args)` com o nome em `name`: o intervalo do `n`, os argumentos e o `)` final. */
function evalfDigits(tokens: readonly Token[], name: number) {
  const bracket = skipBlank(tokens, name + 1);
  if (tokens[bracket]?.text !== '[') return null;
  const index = matchGroup(tokens, bracket);
  if (!index || index.args.length !== 1) return null;
  const open = skipBlank(tokens, index.close + 1);
  const group = tokens[open]?.text === '(' ? matchGroup(tokens, open) : null;
  if (!group || group.args.every(([a, b]) => skipBlank(tokens, a) >= b)) return null;
  return { n: index.args[0], args: group.args, close: group.close };
}

/** O nome em `i` é chamado com algum argumento? */
function isCall(tokens: readonly Token[], i: number): boolean {
  const open = skipBlank(tokens, i + 1);
  return tokens[open]?.text === '(' && tokens[skipBlank(tokens, open + 1)]?.text !== ')';
}

/** `pkg[fn]` com pkg conhecido → { name: fn, end: índice do `]` }. */
function qualified(tokens: readonly Token[], i: number): { name: string; end: number } | null {
  if (!MAPLE_PACKAGES.has(tokens[i].text)) return null;
  const open = skipBlank(tokens, i + 1);
  if (tokens[open]?.text !== '[') return null;
  const inner = skipBlank(tokens, open + 1);
  const close = skipBlank(tokens, inner + 1);
  if (tokens[inner]?.kind !== 'name' || tokens[close]?.text !== ']') return null;
  return { name: tokens[inner].text, end: close };
}

/**
 * Instrução que é só uma chamada a um shim nativo (`with(plots)`): devolve o shim e os
 * argumentos em texto; `null` se não for o caso.
 */
export function nativeCall(code: string, index: ShimIndex = SHIM_INDEX): { shim: Shim; args: string[] } | null {
  const tokens = tokenize(code);
  const head = skipBlank(tokens, 0);
  const shim = tokens[head]?.kind === 'name' ? index.byMaple.get(tokens[head].text) : undefined;
  if (!shim?.native) return null;
  const open = skipBlank(tokens, head + 1);
  const group = tokens[open]?.text === '(' ? matchGroup(tokens, open) : null;
  const operand = tokens[open]?.kind;
  if (shim.command && (operand === 'str' || operand === 'name' || operand === 'qname')) {
    return { shim, args: [detokenize(tokens.slice(open))] };
  }
  if (!group || skipBlank(tokens, group.close + 1) < tokens.length) return null;
  const args = group.args.map(([a, b]) => detokenize(tokens.slice(a, b))).filter((a) => a.trim() !== '');
  return { shim, args };
}
