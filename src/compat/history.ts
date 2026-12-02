/**
 * `%`, `%%` e `%%%` do Maple: os três últimos resultados que não foram NULL (inclusive de
 * atribuições e de instruções terminadas em `:`). O Giac não tem nada equivalente (`ans()` é
 * poluído pelas chamadas internas), então o engine guarda cada resultado em `calc_h1..calc_h3`
 * (como lista, para sequências como as raízes de `solve` caberem) e o `%` do código do usuário
 * vira `calc_unseq(calc_h1)`: um resultado só sai como ele é, vários como sequência.
 */
import { HELPER_PREFIX as P, UNSEQ } from './shims/types';
import { detokenize, matchGroup, skipBlank, tokenize, type Token } from './tokens';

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
  // uma série fica como o Giac a escreve: o regroup invertia os termos e deixava o O(...) na frente
  `${P}simp := proc(${P}ve)
    if type(${P}ve) = DOM_SYMBOLIC then if contains(string(${P}ve), "order_size") > 0 then return ${P}ve fi fi;
    if type(${P}ve) = DOM_SYMBOLIC or type(${P}ve) = DOM_LIST then regroup(eval(${P}ve)) else ${P}ve fi end proc;`,
  `${P}hpush := proc(${P}vV, ${P}vw) global ${P}h1, ${P}h2, ${P}h3; local ${P}vR;
    ${P}vR := map(${P}simp, ${P}vV);
    if nops(${P}vR) > 0 then ${P}h3 := ${P}h2; ${P}h2 := ${P}h1; ${P}h1 := ${P}vR fi;
    if ${P}vw = 1 then string(${P}vR) else 0 fi
  end proc;`,
  // resultado com aspas: o que está em calc_hnew é lido um nível só, sem avaliar de novo, e o
  // regroup (calc_vg = 1) só quando não há chamadas, que ele executaria
  `${P}hquote := proc(${P}vg, ${P}vw) global ${P}h1, ${P}h2, ${P}h3, ${P}hnew; local ${P}vR;
    ${P}vR := eval(${P}hnew, 1);
    if ${P}vg = 1 then
      ${P}vR := map(${P}vq -> if type(${P}vq) = DOM_SYMBOLIC or type(${P}vq) = DOM_LIST then regroup(${P}vq) else ${P}vq fi, ${P}vR)
    fi;
    if nops(${P}vR) > 0 then ${P}h3 := ${P}h2; ${P}h2 := ${P}h1; ${P}h1 := ${P}vR fi;
    if ${P}vw = 1 then string(${P}vR) else 0 fi
  end proc;`,
];

/**
 * `x := 'x'` (ou `x, y := 'x', 'y'`), que no Maple desatribui: os nomes, ou `null`. O Giac
 * devolve o valor antigo (ou "No such variable"), então o engine desatribui e mostra `x := x`.
 */
export function selfUnassigned(code: string): string[] | null {
  const parts = tokenize(code).filter((t) => t.kind !== 'space' && t.kind !== 'comment');
  const assign = parts.findIndex((t) => t.text === ':=');
  const count = (assign + 1) / 2;
  // nome (, nome)* := 'nome' (, 'nome')*
  if (assign < 1 || !Number.isInteger(count) || parts.length !== assign + 4 * count) return null;
  const names: string[] = [];
  for (let k = 0; k < count; k++) {
    const left = parts[2 * k];
    const [open, right, close] = parts.slice(assign + 1 + 4 * k, assign + 4 + 4 * k);
    const comma = k === count - 1 || (parts[2 * k + 1].text === ',' && parts[assign + 4 + 4 * k].text === ',');
    if (!comma || left.kind !== 'name' || right.text !== left.text || open.text !== "'" || close.text !== "'") return null;
    names.push(left.text);
  }
  return names;
}

/** A instrução é só um `ifactor(...)`, atribuído ou não? O produto não pode ser reavaliado. */
export function isFactorization(code: string): boolean {
  const tokens = tokenize(code);
  let i = skipBlank(tokens, 0);
  const next = skipBlank(tokens, i + 1);
  if (tokens[i]?.kind === 'name' && tokens[next]?.text === ':=') i = skipBlank(tokens, next + 1);
  // `factor(n)` vira um `ifte` que escolhe `ifactor` para inteiros (ver o shim `factor`)
  if (tokens[i]?.text !== 'ifactor' && tokens[i]?.text !== 'ifte') return false;
  const open = skipBlank(tokens, i + 1);
  const call = tokens[open]?.text === '(' ? matchGroup(tokens, open) : null;
  if (call === null || skipBlank(tokens, call.close + 1) < tokens.length) return false;
  return tokens[i].text === 'ifactor' || tokens.slice(open, call.close).some((t) => t.text === 'ifactor');
}

/** Palavras reservadas antes de um `(`, que então não é uma chamada. */
const NOT_CALLED = new Set([
  'and', 'by', 'do', 'elif', 'else', 'from', 'if', 'in', 'intersect', 'minus', 'mod', 'not', 'or', 'then', 'to', 'union',
  'while', 'xor',
]);

/**
 * A instrução tem aspas de não-avaliação que chegam ao resultado (`'x'`, `y := 'x'`,
 * `['a', 'b']`)? No Maple o resultado aparece como foi escrito; o `calc_simp` o avaliaria de
 * novo. Aspas dentro de uma chamada ou de um índice (`sum('k', 'k'=1..3)`, `rho['a']`) não contam.
 */
export function isQuoted(code: string): boolean {
  if (!code.includes("'")) return false;
  const tokens = tokenize(code);
  /** Para cada grupo aberto: é argumento de chamada ou índice? */
  const open: boolean[] = [];
  let before: Token | undefined;
  for (const t of tokens) {
    if (t.kind === 'space' || t.kind === 'comment') continue;
    if (t.text === '(' || t.text === '[' || t.text === '{') {
      const applied = t.text !== '{' && !!before &&
        (((before.kind === 'name' || before.kind === 'qname') && !NOT_CALLED.has(before.text)) || before.text === ')' || before.text === ']');
      open.push(applied);
    } else if (t.text === ')' || t.text === ']' || t.text === '}') open.pop();
    else if (t.text === "'" && !open.includes(true)) return true;
    before = t;
  }
  return false;
}

/** Funções que, recebendo só `%`, se aplicam a cada elemento de uma sequência. */
const MAPPED = new Set(['evalf']);

/**
 * Troca `%`, `%%`, `%%%` pelo histórico. `%nome` (operador inerte do Maple) fica como está.
 * `evalf(%)` com `%` = sequência (`solve` com duas raízes) vira `calc_unseq(evalf(calc_h1))`:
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
    // f(%) com f em MAPPED: f(calc_unseq(calc_hn)) → calc_unseq(f(calc_hn))
    const close = skipBlank(tokens, i + n);
    const open = lastSignificant(out);
    const fn = open >= 0 && out[open].text === '(' ? lastSignificant(out, open) : -1;
    if (tokens[close]?.text === ')' && fn >= 0 && MAPPED.has(out[fn].text)) {
      const name = out[fn].text;
      out.splice(fn);
      out.push({ kind: 'name', text: `${UNSEQ}(${name}(${h}))` });
      i = close;
      continue;
    }
    out.push({ kind: 'name', text: `${UNSEQ}(${h})` });
    i += n - 1;
  }
  return detokenize(out);
}

/** Índice do último token antes de `end` que não é espaço nem comentário; -1 se não há. */
function lastSignificant(tokens: readonly Token[], end = tokens.length): number {
  for (let k = end - 1; k >= 0; k--) if (tokens[k].kind !== 'space' && tokens[k].kind !== 'comment') return k;
  return -1;
}
