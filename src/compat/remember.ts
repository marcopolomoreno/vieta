/**
 * Atribuição a uma chamada, a tabela de lembrança do Maple: `f(0) := 1` faz `f(0)` valer 1 sem
 * mexer no resto de `f` (o caso comum é a base de uma recursão), e
 * `conjugate(z) := zc` declara o conjugado de um símbolo. No Giac, `f(0) := 1` virava uma tabela.
 *
 * `f(x) := x^2`, com argumentos que são só nomes, continua definindo a função, como no Giac e no
 * Maple moderno (o Maple 6 guardaria na tabela de lembrança). Com um número, uma constante ou uma
 * expressão entre os argumentos, a instrução vira `calc_remember("f", [0], 1)`, que troca `f` por
 * um procedimento que consulta as entradas e, sem achar, chama o que `f` era antes (ou fica
 * indicado, se `f` não tinha valor). Redefinir `f` joga as entradas fora.
 */
import { HELPER_PREFIX as P, UNSEQ } from './shims/types';
import { type Token, skipBlank } from './tokens';

/**
 * Entradas em listas paralelas (chave `"g:[argumentos]"` e `[valor]`), a mais recente por último.
 * `g` numera cada procedimento criado; o nome e o texto dele ficam em `calc_rmn` e `calc_rmw`, para
 * saber se o `f` de agora ainda é o que criamos ou se foi redefinido. Cuidado com os nomes locais: `calc_f`, `calc_g` ou `calc_s` o Giac lê como
 * unidades (farad, grama, segundo).
 */
export const REMEMBER_DEFINE = [
  `${P}rmn := []: ${P}rmw := []: ${P}rmk := []: ${P}rmv := []: ${P}rmo := []:`,
  `${P}rmget := proc(${P}vgen, ${P}vargs) local ${P}idx, ${P}str; ${P}str := cat(${P}vgen, ":", string(${P}vargs));
    for ${P}idx from size(${P}rmk) to 1 by -1 do if ${P}rmk[${P}idx] = ${P}str then return ${P}rmv[${P}idx] fi od;
    return [] end proc;`,
  `${P}remember := proc(${P}vn, ${P}vargs, ${P}vv)
    global ${P}rmn, ${P}rmw, ${P}rmk, ${P}rmv, ${P}rmo, ${P}val, ${P}key;
    local ${P}fun, ${P}gen, ${P}idx, ${P}str, ${P}old;
    ${P}val := ${P}vv; ${P}str := string(${P}vargs);
    ${P}key := cat("(", mid(${P}str, 2, size(${P}str) - 2), ")");
    ${P}fun := expr(${P}vn);
    if type(${P}fun) <> DOM_IDENT and type(${P}fun) <> DOM_FUNC then error("invalid left hand side of assignment") fi;
    # com option remember a entrada vai para a tabela do procedimento (compat/memo.ts), cujo
    # número está escrito nele: calc_mhas(7,[n])
    if type(${P}fun) = DOM_FUNC then
      ${P}old := string(${P}fun);
      ${P}idx := contains(${P}old, "${P}mhas(");
      if ${P}idx > 0 then
        ${P}old := mid(${P}old, ${P}idx + ${`${P}mhas(`.length}, 12);
        ${P}gen := expr(mid(${P}old, 1, contains(${P}old, ",") - 1));
        ${P}mput(${P}gen, ${P}vargs, [${P}vv]);
        return ${P}vv
      fi
    fi;
    ${P}gen := 0;
    if type(${P}fun) = DOM_FUNC then
      ${P}str := string(${P}fun);
      for ${P}idx from 1 to size(${P}rmn) do
        if ${P}rmn[${P}idx] = ${P}vn then
          if ${P}rmw[${P}idx] = ${P}str then ${P}gen := ${P}idx fi
        fi
      od
    fi;
    if ${P}gen = 0 then
      ${P}rmn := append(${P}rmn, ${P}vn);
      ${P}gen := size(${P}rmn);
      if type(${P}fun) = DOM_FUNC then ${P}rmo := append(${P}rmo, ${P}fun); ${P}old := cat("${P}rmo[", ${P}gen, "]")
      else ${P}rmo := append(${P}rmo, 0); ${P}old := cat("'", ${P}vn, "'") fi;
      expr(cat(${P}vn, " := proc(${P}ra) local ${P}re; ${P}re := ${P}rmget(", ${P}gen,
        ", [${P}ra]); if size(${P}re) > 0 then return ${UNSEQ}(${P}re) fi; return ", ${P}old, "(${P}ra) end"));
      ${P}rmw := append(${P}rmw, string(expr(${P}vn)))
    fi;
    ${P}rmk := append(${P}rmk, cat(${P}gen, ":", string(${P}vargs)));
    ${P}rmv := append(${P}rmv, [${P}vv]);
    ${P}vv end proc;`,
];

/** Constantes: como argumento, são um valor, não o nome de um parâmetro. */
const CONSTANTS = new Set(['Pi', 'I', 'infinity', 'true', 'false', 'FAIL', 'NULL']);

/**
 * Procedimento do Giac que recebe as entradas das funções que não se podem redefinir. O
 * `conjugate` é o `conj` do Giac; depois da primeira entrada, o engine passa as chamadas para ele.
 */
const BUILTINS = new Map([['conj', `${P}conjugate`], [`${P}conjugate`, `${P}conjugate`]]);
export const REMEMBERED_CONJUGATE = `${P}conjugate`;

/** Nome do procedimento que guarda as entradas de `name(...)`. */
export const rememberTarget = (name: string): string => BUILTINS.get(name) ?? name;

/**
 * `name(args) := …` guarda uma entrada (e não define a função)? `args` são os intervalos dos
 * argumentos. Um parâmetro com tipo (`x::integer`) é sempre de definição.
 */
export function isRemember(name: string, tokens: readonly Token[], args: readonly [number, number][]): boolean {
  let value = BUILTINS.has(name);
  let given = 0;
  for (const [from, to] of args) {
    const first = skipBlank(tokens, from);
    if (first >= to) continue;
    given++;
    for (let i = from; i < to; i++) if (tokens[i].text === '::') return false;
    const alone = skipBlank(tokens, first + 1) >= to;
    if (!alone || tokens[first].kind !== 'name' || CONSTANTS.has(tokens[first].text)) value = true;
  }
  return value && given > 0;
}
