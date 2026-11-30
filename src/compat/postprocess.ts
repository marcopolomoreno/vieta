/**
 * Pós-processador: desfaz na saída do Giac as trocas de nome do pré-processador
 * (`re` → `Re`, `Gamma__` → `Gamma`, `calc_trapezoid` → `trapezoid`).
 */
import { SHIM_INDEX, type ShimIndex } from './shims';
import { LOOP_COUNTER } from './loops';
import { ADDALL, DESUM, HELPER_PREFIX, PRANGE, PROTECT_SUFFIX, RANGE, UNSEQ } from './shims/types';
import { matchGroup, skipBlank, tokenize } from './tokens';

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

export type PostMode = 'math' | 'text';

export function postprocess(text: string, mode: PostMode = 'math', index: ShimIndex = SHIM_INDEX): string {
  if (!text) return text;
  // ecos de erro podem trazer as leituras indexadas reescritas: calc_ix(W,"W",[ab]) → W[ab]
  if (text.includes(`${HELPER_PREFIX}ix(`)) text = text.replace(INDEXED_READ, '$1[$2]');
  if (text.includes(ODE_PROC)) text = hideOdeProcs(text);
  if (text.includes(LOOP_COUNTER)) text = hideCounters(text);
  if ([...RANGES.keys(), ...WRAPPERS.keys()].some((w) => text.includes(`${w}(`))) text = unwrap(text);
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
