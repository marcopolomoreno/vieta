/**
 * Pós-processador: desfaz na saída do Giac as trocas de nome do pré-processador
 * (`re` → `Re`, `Gamma__` → `Gamma`, `calc_trapezoid` → `trapezoid`).
 */
import { SHIM_INDEX, type ShimIndex } from './shims';
import { HELPER_PREFIX, PROTECT_SUFFIX } from './shims/types';
import { tokenize } from './tokens';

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

export type PostMode = 'math' | 'text';

export function postprocess(text: string, mode: PostMode = 'math', index: ShimIndex = SHIM_INDEX): string {
  if (!text) return text;
  // ecos de erro podem trazer as leituras indexadas reescritas: calc_ix(W,"W",[ab]) → W[ab]
  if (text.includes(`${HELPER_PREFIX}ix(`)) text = text.replace(INDEXED_READ, '$1[$2]');
  if (text.includes(ODE_PROC)) text = hideOdeProcs(text);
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
