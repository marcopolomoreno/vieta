/**
 * Pós-processador: desfaz na saída do Giac as trocas de nome do pré-processador
 * (`re` → `Re`, `Gamma__` → `Gamma`, `calc_trapezoid` → `trapezoid`).
 */
import { SHIM_INDEX, type ShimIndex } from './shims';
import { HELPER_PREFIX, PROTECT_SUFFIX } from './shims/types';
import { tokenize } from './tokens';

/**
 * `math`: expressão (resultado, `lprint`, mensagem de erro): desfaz todas as trocas.
 * `text`: texto livre do usuário (`printf`): só os nomes inventados pelo pré-processador, para
 * não transformar uma palavra como "re" em "Re".
 */
export type PostMode = 'math' | 'text';

export function postprocess(text: string, mode: PostMode = 'math', index: ShimIndex = SHIM_INDEX): string {
  if (!text) return text;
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
