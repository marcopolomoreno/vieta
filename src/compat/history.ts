/**
 * `%`, `%%` e `%%%` do Maple: os três últimos resultados que não foram NULL (inclusive de
 * atribuições e de instruções terminadas em `:`). O Giac não tem nada equivalente (`ans()` é
 * poluído pelas chamadas internas), então o engine guarda cada resultado em `calc_h1..calc_h3`
 * (como lista, para sequências como as raízes de `solve` caberem) e o `%` do código do usuário
 * vira `calc_ditto(calc_h1)`.
 */
import { HELPER_PREFIX as P } from './shims/types';
import { detokenize, skipBlank, tokenize, type Token } from './tokens';

/**
 * Guarda `V` (lista com o resultado) no histórico se não for vazia e devolve o resultado em
 * texto quando `want` = 1. A forma exibida e a guardada passam por `calc_simp`, que junta
 * termos e fatores iguais como a simplificação automática do Maple (`a+a` → `2*a`).
 */
export const HISTORY_DEFINE = [
  `${P}h1 := []: ${P}h2 := []: ${P}h3 := []:`,
  // locais com prefixo: o Giac tem escopo dinâmico e o resultado pode conter nomes como e, V
  // eval antes do regroup: uma segunda passada achata quocientes aninhados (2*Pi/(10*sqrt(3)/3)
  // → 3/5*Pi/sqrt(3); sem ela o regroup deixa 6*1/10*Pi/sqrt(3))
  `${P}simp := proc(${P}ve) if type(${P}ve) = DOM_SYMBOLIC or type(${P}ve) = DOM_LIST then regroup(eval(${P}ve)) else ${P}ve fi end proc;`,
  `${P}hpush := proc(${P}vV, ${P}vw) global ${P}h1, ${P}h2, ${P}h3; local ${P}vR;
    ${P}vR := map(${P}simp, ${P}vV);
    if nops(${P}vR) > 0 then ${P}h3 := ${P}h2; ${P}h2 := ${P}h1; ${P}h1 := ${P}vR fi;
    if ${P}vw = 1 then string(${P}vR) else 0 fi
  end proc;`,
  // um resultado só sai da lista como ele é: o op() do Giac devolveria uma sequência de um
  // elemento, que int, factor e outros tratam como lista (int(%, x) dava [x*sin(x)])
  `${P}ditto := proc(${P}vl) if size(${P}vl) = 1 then ${P}vl[1] else op(${P}vl) fi end proc;`,
];

/** Funções que, recebendo só `%`, se aplicam a cada elemento de uma sequência. */
const MAPPED = new Set(['evalf']);

/**
 * Troca `%`, `%%`, `%%%` pelo histórico. `%nome` (operador inerte do Maple) fica como está.
 * `evalf(%)` com `%` = sequência (`solve` com duas raízes) vira `calc_ditto(evalf(calc_h1))`:
 * o `evalf(a, b)` leria `b` como número de dígitos.
 */
export function rewriteDitto(code: string): string {
  if (!code.includes('%')) return code;
  const tokens = tokenize(code);
  const out: Token[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.text !== '%') {
      out.push(t);
      continue;
    }
    let n = 1;
    while (n < 3 && tokens[i + n]?.text === '%') n++;
    const after = tokens[i + n];
    if (after && (after.kind === 'name' || after.kind === 'qname')) {
      for (let k = 0; k < n; k++) out.push(tokens[i + k]);
      i += n - 1;
      continue;
    }
    const h = `${P}h${n}`;
    // f(%) com f em MAPPED: f(calc_ditto(calc_hn)) → calc_ditto(f(calc_hn))
    const close = skipBlank(tokens, i + n);
    const open = lastSignificant(out);
    const fn = open >= 0 && out[open].text === '(' ? lastSignificant(out, open) : -1;
    if (tokens[close]?.text === ')' && fn >= 0 && MAPPED.has(out[fn].text)) {
      const name = out[fn].text;
      out.splice(fn);
      out.push({ kind: 'name', text: `${P}ditto(${name}(${h}))` });
      i = close;
      continue;
    }
    out.push({ kind: 'name', text: `${P}ditto(${h})` });
    i += n - 1;
  }
  return detokenize(out);
}

/** Índice do último token antes de `end` que não é espaço nem comentário; -1 se não há. */
function lastSignificant(tokens: readonly Token[], end = tokens.length): number {
  for (let k = end - 1; k >= 0; k--) if (tokens[k].kind !== 'space' && tokens[k].kind !== 'comment') return k;
  return -1;
}
