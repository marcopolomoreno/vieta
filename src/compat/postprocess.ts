/**
 * Pós-processador: desfaz na saída do Giac as trocas de nome do pré-processador
 * (`re` → `Re`, `Gamma__` → `Gamma`, `calc_trapezoid` → `trapezoid`).
 */
import { SHIM_INDEX, type ShimIndex } from './shims';
import { LOOP_COUNTER } from './loops';
import { restoreMemo } from './memo';
import { ADDALL, BRANCH, DESUM, HELPER_PREFIX, PRANGE, PROTECT_SUFFIX, RANGE, UNSEQ } from './shims/types';
import { type Token, detokenize, matchGroup, skipBlank, tokenize } from './tokens';

const INDEXED_READ = new RegExp(`${HELPER_PREFIX}ix\\(([A-Za-z_][A-Za-z0-9_]*),"[^"]*",\\[([^\\]]*)\\]\\)`, 'g');

/**
 * `math`: expressão (resultado, `lprint`, mensagem de erro): desfaz todas as trocas.
 * `text`: texto livre do usuário (`printf`): só os nomes inventados pelo pré-processador, para
 * não transformar uma palavra como "re" em "Re".
 */
/** Procedimento devolvido por dsolve(..., numeric) (`plots.ts`). */
const ODE_PROC = `(${HELPER_PREFIX}arg)->`;

/**
 * O procedimento de dsolve(..., numeric) é mostrado como no Maple: `proc(rkf45_x) ... end proc`
 * (ou `proc(t) ... end proc` em output=listprocedure), não com o corpo do auxiliar.
 */
export function hideOdeProcs(text: string): string {
  let out = '';
  let i = 0;
  for (;;) {
    const at = text.indexOf(ODE_PROC, i);
    if (at < 0) return (out + text.slice(i)).replace(/\(\s*(proc\(\w+\) \.\.\. end proc)\s*\)/g, '$1').trim();
    out += text.slice(i, at) + (text.slice(0, at).trim() === '' ? 'proc(rkf45_x) ... end proc' : 'proc(t) ... end proc');
    // fim da função: vírgula ou fechamento no nível dela (strings podem ter vírgulas)
    let depth = 0;
    let j = at + ODE_PROC.length;
    for (; j < text.length; j++) {
      const c = text[j];
      if (c === '"') {
        for (j++; j < text.length && !(text[j] === '"' && text[j + 1] !== '"'); j++) if (text[j] === '"') j++;
      } else if ('([{'.includes(c)) depth++;
      else if (')]}'.includes(c)) {
        if (depth === 0) break;
        depth--;
      } else if (c === ',' && depth === 0) break;
    }
    i = j;
  }
}

/** Embrulhos `calc_nome([…])` do pré-processador → o que fica no lugar do nome na saída. */
const WRAPPERS = new Map([[UNSEQ, ''], [ADDALL, 'add']]);

/** Auxiliares (de intervalo e das somas indicadas) → quantos argumentos recebem; fica só o primeiro. */
const RANGES = new Map([[RANGE, 2], [PRANGE, 1], [DESUM, 2]]);

/**
 * `calc_unseq([seq(…)])`, `calc_rng(a..b,1)`, `calc_prng(a..b)` e o `product` que veio de um
 * `mul` (procedimentos exibidos, ecos de erro) voltam a ser o que o usuário escreveu.
 */
function unwrap(text: string): string {
  const tokens = tokenize(text);
  const out = tokens.map((t) => t.text);
  tokens.forEach((t, i) => {
    const paren = skipBlank(tokens, i + 1);
    // o `mul` num intervalo é calculado pelo `product`; só nele o intervalo vem guardado
    if (t.text === 'product' && tokens[paren]?.text === '(') {
      const range = matchGroup(tokens, paren)?.args[1];
      if (range && tokens.slice(...range).some((x) => x.text === PRANGE)) out[i] = 'mul';
      return;
    }
    const arity = RANGES.get(t.text);
    if (arity !== undefined && tokens[paren]?.text === '(') {
      // fica só o primeiro argumento
      const group = matchGroup(tokens, paren);
      if (group?.args.length === arity) {
        out[i] = out[paren] = '';
        out.fill('', group.args[0][1], group.close + 1);
      }
      return;
    }
    const name = WRAPPERS.get(t.text);
    if (name === undefined) return;
    const bracket = skipBlank(tokens, paren + 1);
    if (tokens[paren]?.text !== '(' || tokens[bracket]?.text !== '[') return;
    const outer = matchGroup(tokens, paren);
    const inner = matchGroup(tokens, bracket);
    if (!outer || !inner || skipBlank(tokens, inner.close + 1) !== outer.close) return;
    out[i] = name;
    out[bracket] = out[inner.close] = '';
    // sem nome não sobram os parênteses
    if (name === '') out[paren] = out[outer.close] = '';
  });
  return out.join('');
}

/**
 * O `` `if`(c, a, b) `` de um procedimento exibido (`if c then calc_branch([a]); else … fi`) ou
 * de um eco de erro (`ifte(c, calc_branch([a]), …)`) volta a ser o que o usuário escreveu.
 */
function restoreIf(text: string): string {
  const tokens: Token[] = tokenize(text);
  const next = (i: number) => skipBlank(tokens, i + 1);
  /** `calc_branch([x])` em `i`: o conteúdo e o índice do `)`. */
  const branch = (i: number): { value: string; end: number } | null => {
    if (tokens[i]?.text !== BRANCH || tokens[next(i)]?.text !== '(') return null;
    const call = matchGroup(tokens, next(i));
    const list = next(next(i));
    const inner = tokens[list]?.text === '[' ? matchGroup(tokens, list) : null;
    if (!call || !inner) return null;
    return { value: detokenize(tokens.slice(list + 1, inner.close)).trim() || 'NULL', end: call.close };
  };
  const replace = (from: number, to: number, condition: [number, number], a: string, b: string) => {
    const c = detokenize(tokens.slice(...condition)).trim();
    tokens.splice(from, to - from + 1, { kind: 'name', text: `\`if\`(${c},${a},${b})` });
  };
  // de trás para a frente: os de dentro primeiro
  for (let i = tokens.length - 1; i >= 0; i--) {
    if (tokens[i].text === 'ifte' && tokens[next(i)]?.text === '(') {
      const call = matchGroup(tokens, next(i));
      if (call?.args.length !== 3) continue;
      const [a, b] = [branch(skipBlank(tokens, call.args[1][0])), branch(skipBlank(tokens, call.args[2][0]))];
      if (a && b) replace(i, call.close, call.args[0], a.value, b.value);
    } else if (tokens[i].text === 'if') {
      let then = next(i);
      while (then < tokens.length && tokens[then].text !== 'then') then++;
      const a = branch(next(then));
      if (!a) continue;
      // `; else calc_branch([b]); fi`
      const semi = next(a.end);
      const other = next(semi);
      const b = tokens[other]?.text === 'else' ? branch(next(other)) : null;
      if (tokens[semi]?.text !== ';' || !b) continue;
      const last = next(b.end);
      const fi = next(last);
      if (tokens[last]?.text === ';' && tokens[fi]?.text === 'fi') replace(i, fi, [i + 1, then], a.value, b.value);
    }
  }
  return detokenize(tokens);
}

/** Tira dos procedimentos exibidos o contador escondido dos laços sem `for` (`compat/loops.ts`). */
function hideCounters(text: string): string {
  const counter = `${LOOP_COUNTER}\\d+`;
  return text
    // laço sem fim: o Giac o exibe como `for calc_loop1 from 1 while 1 do`
    .replace(new RegExp(`\\bfor\\s+${counter}\\s+from\\s+1\\s+while\\s+1\\s+(?=do\\b)`, 'g'), '')
    .replace(new RegExp(`\\bfor\\s+${counter}\\s+(?:from\\s+1\\s+(?=to\\b))?`, 'g'), '')
    .replace(new RegExp(`\\blocal\\s+${counter}(?:\\s*,\\s*${counter})*\\s*;\\s*`, 'g'), '')
    .replace(new RegExp(`\\b${counter}\\s*,\\s*`, 'g'), '');
}

/** Palavras depois das quais um `+` é sinal, e não soma. */
const BEFORE_SIGN = new Set(['and', 'or', 'not', 'if', 'then', 'else', 'elif', 'return', 'from', 'to', 'by', 'while', 'do']);

/**
 * O Giac escreve o infinito positivo com sinal (`+infinity`, `x=(+infinity)`, `x++infinity`);
 * no Maple ele é só `infinity`. Sem sinal, `infinity` no Giac é o de `1/0` ou de um limite com
 * lados diferentes, que aparece como `undefined` (no limite, como no Maple; confundido com o
 * positivo, enganaria). O que o usuário escreve chega aqui como `plus_inf`, sempre com sinal.
 */
function mapleInfinity(text: string): string {
  const tokens = tokenize(text);
  const previous = (i: number): number => {
    let j = i - 1;
    while (j >= 0 && (tokens[j].kind === 'space' || tokens[j].kind === 'comment')) j--;
    return j;
  };
  /** O token em `i` termina um operando (então o que vem depois não é sinal nem abre argumentos)? */
  const operand = (i: number): boolean => {
    const t = tokens[i];
    if (!t) return false;
    if (t.kind === 'name') return !BEFORE_SIGN.has(t.text);
    return t.kind !== 'op' || [')', ']', '}', '!'].includes(t.text);
  };
  for (let i = tokens.length - 1; i >= 0; i--) {
    if (tokens[i].text !== 'infinity') continue;
    const sign = previous(i);
    if (tokens[sign]?.text === '-') continue;
    if (tokens[sign]?.text !== '+' || operand(previous(sign))) {
      tokens[i] = { kind: 'name', text: 'undefined' };
      continue;
    }
    tokens.splice(sign, i - sign);
    // `(+infinity)` sozinho entre parênteses, que não sejam os de uma chamada
    const open = previous(sign);
    const close = skipBlank(tokens, sign + 1);
    if (tokens[open]?.text === '(' && tokens[close]?.text === ')' && !operand(previous(open))) {
      tokens.splice(close, 1);
      tokens.splice(open, 1);
      i = open;
    } else i = sign;
  }
  return detokenize(tokens);
}

export type PostMode = 'math' | 'text';

/** Nomes de tipo que também são comandos do Giac, que os escreve entre aspas (`whattype`). */
const QUOTED_TYPE_NAME = /(?<![\w'])'(float|string|table|complex|array)'(?![\w'(])/g;

export function postprocess(text: string, mode: PostMode = 'math', index: ShimIndex = SHIM_INDEX): string {
  if (!text) return text;
  // ecos de erro podem trazer as leituras indexadas reescritas: calc_ix(W,"W",[ab]) → W[ab]
  if (text.includes(`${HELPER_PREFIX}ix(`)) text = text.replace(INDEXED_READ, '$1[$2]');
  if (text.includes(ODE_PROC)) text = hideOdeProcs(text);
  if (text.includes('infinity')) text = mapleInfinity(text);
  if (text.includes(`${BRANCH}(`)) text = restoreIf(text);
  if (text.includes(`${HELPER_PREFIX}mhas(`)) text = restoreMemo(text);
  if (text.includes(LOOP_COUNTER)) text = hideCounters(text);
  if ([...RANGES.keys(), ...WRAPPERS.keys()].some((w) => text.includes(`${w}(`))) text = unwrap(text);
  if (mode === 'math') text = text.replace(QUOTED_TYPE_NAME, '$1');
  return tokenize(text)
    .map((t) => {
      if (t.kind !== 'name') return t.text;
      const maple = index.reverse.get(t.text);
      if (!maple) return t.text;
      if (mode === 'text' && !t.text.endsWith(PROTECT_SUFFIX) && !t.text.startsWith(HELPER_PREFIX)) return t.text;
      return maple;
    })
    .join('');
}
