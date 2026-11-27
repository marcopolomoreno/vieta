/**
 * Nomes indexados (`W[ab]`, `rho[12,a]`) com a semântica do Maple.
 *
 * No Giac, depois de `W[dc] := -1` o nome `W` vira tabela, e toda entrada não atribuída vale
 * 0: `W[ab]` some das equações e o `solve` não acha a incógnita. No Maple ela continua sendo
 * o nome `W[ab]`. Além disso a tabela do Giac é esparsa: guardar 0 apaga a entrada.
 *
 * O Giac aceita identificadores com colchetes entre crases (`` `W[ab]` ``): é um símbolo
 * comum, impresso como `W[ab]`. Então:
 *   leitura  N[i]      → calc_ix(N, "N", [i]): valor da tabela se houver (≠ 0); senão o
 *                        símbolo `N[i]` (que vale o que lhe foi atribuído, ou ele mesmo)
 *   escrita  N[i] := v → N[i] := calc_set(N, "N", [i], v): guarda na tabela e no símbolo
 * Listas, matrizes e strings indexadas seguem nativas. Corpos de `proc` ficam intactos
 * (locais e parâmetros de procedimento são outra história).
 */
import { HELPER_PREFIX } from './shims/types';
import { type Token, detokenize, matchGroup, skipBlank, tokenize } from './tokens';

const P = HELPER_PREFIX;

/** Nome do símbolo `N[i,j]` a partir do nome e da lista de índices (código Giac). */
const SYMBOL_NAME = `s := cat("\`", n, "[", string(k[1])); for i from 2 to size(k) do s := cat(s, ",", string(k[i])) od; cat(s, "]\`")`;

export const INDEXED_DEFINE = `${P}at := proc(t, k) if size(k)=1 then t[k[1]] elif size(k)=2 then t[k[1],k[2]] else t[op(k)] fi end proc;
  ${P}symname := proc(n, k) local s, i; ${SYMBOL_NAME} end proc;
  ${P}ix := proc(t, n, k) local v;
    if type(t)==DOM_MAP then v := ${P}at(t, k); if type(v)<>DOM_INT or v<>0 then return v fi
    elif type(t)<>DOM_IDENT then return ${P}at(t, k) fi;
    expr(${P}symname(n, k)) end proc;
  ${P}set := proc(t, n, k, v) global ${P}val;
    if type(t)==DOM_LIST or type(t)==DOM_STRING then return v fi;
    ${P}val := v; expr(cat(${P}symname(n, k), ":=${P}val")); v end proc`;

const OPENERS = new Set(['proc', 'module', 'if', 'do', 'try', 'use']);
const CLOSERS = new Set(['end', 'fi', 'od']);
const END_QUALIFIERS = new Set(['proc', 'module', 'if', 'do', 'try', 'use']);
/** Palavras que terminam o lado direito de uma atribuição dentro de if/for. */
const RHS_STOP = new Set(['od', 'fi', 'end', 'else', 'elif', 'then', 'do', 'catch', 'finally']);

export function rewriteIndexed(code: string): string {
  const tokens = tokenize(code);
  return range(tokens, 0, tokens.length);
}

function range(tokens: readonly Token[], from: number, to: number): string {
  let out = '';
  let quoted = false;
  for (let i = from; i < to; i++) {
    const t = tokens[i];
    if (t.kind === 'op' && t.text === "'") quoted = !quoted;
    if (quoted || t.kind !== 'name') {
      out += t.text;
      continue;
    }
    if (t.text === 'proc' || t.text === 'module') {
      const end = blockEnd(tokens, i, to);
      out += detokenize(tokens.slice(i, end));
      i = end - 1;
      continue;
    }
    const prev = previous(tokens, i);
    const open = skipBlank(tokens, i + 1);
    const group = tokens[open]?.text === '[' && prev !== ':-' && prev !== '.' ? matchGroup(tokens, open) : null;
    if (!group) {
      out += t.text;
      continue;
    }
    const blank = group.args.length === 1 && skipBlank(tokens, group.args[0][0]) >= group.args[0][1];
    const after = skipBlank(tokens, group.close + 1);
    const next = tokens[after]?.text;
    const idx = group.args.map(([a, b]) => range(tokens, a, b).trim()).join(',');
    // f[1](x), D[1](f), A[1][2] e A[]: ficam nativos (só os índices são reescritos)
    if (blank || next === '(' || next === '[') {
      out += `${t.text}[${idx}]`;
      i = group.close;
      continue;
    }
    const name = t.text;
    if (next === ':=') {
      const rhsEnd = rhsEndOf(tokens, after + 1, to);
      const rhs = range(tokens, after + 1, rhsEnd);
      const trail = /\s*$/.exec(rhs)![0];
      out += `${name}[${idx}] := ${P}set(${name},"${name}",[${idx}],${rhs.trim()})${trail}`;
      i = rhsEnd - 1;
      continue;
    }
    out += `${P}ix(${name},"${name}",[${idx}])`;
    i = group.close;
  }
  return out;
}

function previous(tokens: readonly Token[], i: number): string | undefined {
  for (let j = i - 1; j >= 0; j--) {
    if (tokens[j].kind !== 'space' && tokens[j].kind !== 'comment') return tokens[j].text;
  }
  return undefined;
}

/** Índice logo depois do `end` que fecha o bloco aberto em `start`. */
function blockEnd(tokens: readonly Token[], start: number, to: number): number {
  let depth = 0;
  for (let i = start; i < to; i++) {
    const t = tokens[i];
    if (t.kind !== 'name') continue;
    if (OPENERS.has(t.text)) depth++;
    else if (CLOSERS.has(t.text)) {
      depth--;
      if (t.text === 'end') {
        const q = skipBlank(tokens, i + 1);
        if (tokens[q]?.kind === 'name' && END_QUALIFIERS.has(tokens[q].text)) i = q;
      }
      if (depth === 0) return i + 1;
    }
  }
  return to;
}

/** Fim do lado direito de uma atribuição: `;`, `:`, ou palavra que fecha o if/for em volta. */
function rhsEndOf(tokens: readonly Token[], start: number, to: number): number {
  let depth = 0;
  for (let i = start; i < to; i++) {
    const t = tokens[i];
    if (t.kind === 'op') {
      if ('([{'.includes(t.text)) depth++;
      else if (')]}'.includes(t.text)) {
        if (depth === 0) return i;
        depth--;
      } else if (depth === 0 && (t.text === ';' || t.text === ':' || t.text === ',')) return i;
    } else if (t.kind === 'name') {
      if (OPENERS.has(t.text)) {
        i = blockEnd(tokens, i, to) - 1; // proc/if dentro do valor
      } else if (depth === 0 && RHS_STOP.has(t.text)) return i;
    }
  }
  return to;
}
