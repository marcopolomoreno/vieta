/**
 * `option remember`. O Giac aceita a opção e não faz nada: uma recursão como a de Fibonacci
 * ficava exponencial e não terminava. Aqui cada chamada do procedimento a si mesmo passa por uma
 * tabela:
 *
 *   f(n-1)  →  ifte(calc_mhas(7,[n-1]), calc_mget(7,[n-1]), calc_mput(7,[n-1],[f(n-1)]))
 *
 * A troca é feita onde a chamada está, e não num procedimento em volta, para a recursão não
 * gastar dois níveis por passo (o Giac para em 100). O corpo começa consultando a tabela, que é
 * onde vão as entradas de `f(0) := 1` (`compat/remember.ts`). Cada definição ganha um número,
 * então redefinir o procedimento começa de uma tabela vazia; `forget` esvazia todas. O
 * pós-processador tira tudo isso dos procedimentos exibidos.
 */
import { HELPER_PREFIX as P, type Shim, UNSEQ } from './shims/types';
import { type Token, detokenize, matchGroup, skipBlank, tokenize } from './tokens';

const OPENERS = new Set(['proc', 'module', 'if', 'do', 'try', 'use']);
const CLOSERS = new Set(['end', 'fi', 'od']);
/** Declarações que podem vir entre `proc(...)` e o corpo. */
const DECLARATIONS = new Set(['local', 'global', 'option', 'options', 'description']);

/** Procedimentos com `option remember` já traduzidos neste kernel. */
let procedures = 0;

export function rewriteMemo(tokens: Token[]): Token[] {
  if (!tokens.some((t) => t.text === 'remember')) return tokens;
  const changes: { from: number; to: number; text: string }[] = [];
  for (let i = 0; i < tokens.length; i++) {
    if (tokens[i].kind !== 'name' || tokens[i].text !== 'proc') continue;
    // só com nome: f := proc(...)
    const assign = previous(tokens, i);
    const name = tokens[previous(tokens, assign)];
    if (tokens[assign]?.text !== ':=' || name?.kind !== 'name') continue;
    const body = rememberedBody(tokens, i);
    if (!body) continue;
    const id = ++procedures;
    // a consulta do começo, pelos parâmetros: `f(0)` chamado de fora acha o que `f(0) := 1` guardou
    const key = `${id},[${body.params.join(',')}]`;
    const guard = body.params.length > 0 ? `if ${P}mhas(${key}) then return ${P}mget(${key}) fi; ` : '';
    changes.push({ from: body.from, to: body.to, text: guard + memoCalls(tokens, body.from, body.to, name.text, id) });
    // o Giac ignora o `option` e não entende o `options`: a declaração sai
    changes.push(...body.options.map((o) => ({ ...o, text: '' })));
    i = body.to;
  }
  if (changes.length === 0) return tokens;
  const out = [...tokens];
  // de trás para a frente, para os índices continuarem valendo
  for (const c of changes.sort((a, b) => b.from - a.from)) out.splice(c.from, c.to - c.from, ...tokenize(c.text));
  return out;
}

interface Span {
  from: number;
  to: number;
}

/** O corpo do `proc` em `at` e as declarações `option`, se ele tem `option remember`. */
function rememberedBody(tokens: readonly Token[], at: number): (Span & { options: Span[]; params: string[] }) | null {
  const open = skipBlank(tokens, at + 1);
  const params = tokens[open]?.text === '(' ? matchGroup(tokens, open) : null;
  if (!params) return null;
  let i = skipBlank(tokens, params.close + 1);
  let remember = false;
  const options: Span[] = [];
  while (DECLARATIONS.has(tokens[i]?.text ?? '')) {
    const start = i;
    const option = tokens[i].text.startsWith('option');
    while (i < tokens.length && tokens[i].text !== ';' && tokens[i].text !== ':') {
      if (option && tokens[i].text === 'remember') remember = true;
      i++;
    }
    if (option) options.push({ from: start, to: i + 1 });
    i = skipBlank(tokens, i + 1);
  }
  if (!remember) return null;
  const end = blockEnd(tokens, at);
  // `proc(n::integer, k)`: os nomes dos parâmetros
  const names = params.args.map(([a, b]) => tokens.slice(a, b).find((t) => t.kind === 'name')?.text);
  return end === null ? null : { from: i, to: end, options, params: names.filter((n) => n !== undefined) };
}

/** Índice do `end` (ou `fi`/`od`) que fecha o bloco aberto em `at`. */
function blockEnd(tokens: readonly Token[], at: number): number | null {
  let depth = 0;
  for (let i = at; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.kind !== 'name') continue;
    if (OPENERS.has(t.text)) depth++;
    else if (CLOSERS.has(t.text)) {
      if (--depth === 0) return i;
      // `end if`, `end do`: o qualificador não abre nada
      const q = skipBlank(tokens, i + 1);
      if (t.text === 'end' && OPENERS.has(tokens[q]?.text ?? '')) i = q;
    }
  }
  return null;
}

/** O código do intervalo com as chamadas a `name` passando pela tabela. */
function memoCalls(tokens: readonly Token[], from: number, to: number, name: string, id: number): string {
  let out = '';
  for (let i = from; i < to; i++) {
    const t = tokens[i];
    const open = skipBlank(tokens, i + 1);
    const call = t.kind === 'name' && t.text === name && tokens[open]?.text === '(' ? matchGroup(tokens, open) : null;
    // `f(n) := v` dentro do corpo guarda um valor: não é uma chamada
    if (!call || tokens[skipBlank(tokens, call.close + 1)]?.text === ':=') {
      out += t.text;
      continue;
    }
    const args = call.args.map(([a, b]) => memoCalls(tokens, a, b, name, id)).join(',');
    if (args.trim() === '') {
      out += t.text;
      continue;
    }
    const key = `${id},[${args}]`;
    out += `ifte(${P}mhas(${key}),${P}mget(${key}),${P}mput(${key},[${name}(${args})]))`;
    i = call.close;
  }
  return out;
}

/** Índice do token anterior a `i` que não é espaço nem comentário; -1 se não há. */
function previous(tokens: readonly Token[], i: number): number {
  let j = i - 1;
  while (j >= 0 && (tokens[j].kind === 'space' || tokens[j].kind === 'comment')) j--;
  return j;
}

/**
 * Nos procedimentos exibidos (`if calc_mhas(…) then …; else calc_mput(…); fi`) e nos ecos de
 * erro (`ifte(calc_mhas(…), …)`), a chamada volta a ser a que o usuário escreveu.
 */
export function restoreMemo(text: string): string {
  const tokens = tokenize(text);
  const next = (i: number) => skipBlank(tokens, i + 1);
  // de trás para a frente: as de dentro primeiro
  for (let i = tokens.length - 1; i >= 0; i--) {
    // `elif calc_mhas(…)`: o Giac junta ao `if` de fora um `else` que só tem a chamada
    const head = tokens[i].text;
    if (head !== 'if' && head !== 'ifte' && head !== 'elif') continue;
    const first = head === 'ifte' ? next(next(i)) : next(i);
    if (tokens[first]?.text !== `${P}mhas`) continue;
    // a consulta do começo do corpo, `if calc_mhas(…) then RETURN(…); fi ;`, sai inteira
    const condition = head === 'if' ? matchGroup(tokens, next(first)) : null;
    const then = condition ? next(condition.close) : -1;
    if (tokens[then]?.text === 'then' && /^return$/i.test(tokens[next(then)]?.text ?? '')) {
      let fi = then;
      while (fi < tokens.length && tokens[fi].text !== 'fi') fi++;
      const semi = next(fi);
      const end = tokens[semi]?.text === ';' ? skipBlank(tokens, semi + 1) : fi + 1;
      tokens.splice(i, end - i);
      continue;
    }
    let put = first;
    while (put < tokens.length && tokens[put].text !== `${P}mput`) put++;
    const group = tokens[next(put)]?.text === '(' ? matchGroup(tokens, next(put)) : null;
    if (!group || group.args.length !== 3) continue;
    const value = detokenize(tokens.slice(...group.args[2])).trim().replace(/^\[([\s\S]*)\]$/, '$1');
    let end: number | undefined;
    if (head === 'ifte') end = matchGroup(tokens, next(i))?.close;
    else {
      const semi = next(group.close);
      const fi = next(semi);
      if (tokens[semi]?.text === ';' && tokens[fi]?.text === 'fi') end = fi;
    }
    if (end === undefined) continue;
    tokens.splice(i, end - i + 1, { kind: 'name', text: head === 'elif' ? `else ${value}; fi` : value });
  }
  return detokenize(tokens);
}

/**
 * A chave é o número do procedimento e os argumentos. Guarda-se `[[valor], 1]`: a tabela do Giac
 * apaga o que vale zero, e uma lista só de zeros conta como zero. A tabela só é tocada por `expr`
 * num texto: com o procedimento chamado de dentro de uma lista, o Giac troca nos auxiliares o
 * nome global pelo valor, e a escrita falharia.
 */
const DEFINE = `${P}mtab := table():
  ${P}mkey := proc(${P}mi, ${P}ml) cat(${P}mi, ":", string(${P}ml)) end proc;
  ${P}mread := proc(${P}ik) expr("${P}mtab[${P}ik]") end proc;
  ${P}mhas := proc(${P}mi, ${P}ml) local ${P}mr; ${P}mr := ${P}mread(${P}mkey(${P}mi, ${P}ml));
    if type(${P}mr) == DOM_LIST then return 1 fi; 0 end proc;
  ${P}mget := proc(${P}mi, ${P}ml) local ${P}mr, ${P}mv; ${P}mr := ${P}mread(${P}mkey(${P}mi, ${P}ml)); ${P}mv := ${P}mr[1]; ${UNSEQ}(${P}mv) end proc;
  ${P}mput := proc(${P}mi, ${P}ml, ${P}mv) local ${P}ik, ${P}iv; ${P}ik := ${P}mkey(${P}mi, ${P}ml); ${P}iv := [${P}mv, 1];
    expr("${P}mtab[${P}ik] := ${P}iv"); ${UNSEQ}(${P}mv) end proc;
  ${P}forget := proc() expr("${P}mtab := table()"); NULL end proc`;

const FIB = 'fib := proc(n) option remember; if n < 2 then n else fib(n-1) + fib(n-2) fi end:';

export const MEMO: Shim[] = [
  {
    maple: 'forget',
    call: () => `${P}forget()`,
    define: DEFINE,
    examples: [
      [`${FIB} fib(80);`, '23416728348467685'],
      [`${FIB} fib(30); forget(fib): fib(31);`, '1346269'],
      ['a := 1: g := proc(n) local k; option remember; if n = 0 then a else g(n-1) + 1 fi end: g(3); a := 10: g(4);', '5'],
      ['a := 1: g := proc(n) option remember; if n = 0 then a else g(n-1) + 1 fi end: g(3): a := 10: forget(g): g(4);', '14'],
      ['q := proc(n) option remember; if n < 2 then 1 else n*q(n-1) fi end; q(60) - 60!;', '0'],
      ['s := proc(n) options remember, system; local k; if n = 0 then return 1 end if; add(s(k), k=0..n-1) end proc: s(40);', '549755813888'],
      ['b := proc(n, k) option remember; if k = 0 or k = n then 1 else b(n-1, k-1) + b(n-1, k) end if end proc: b(40, 20);', '137846528820'],
      ['c := proc(n) option remember; local k; if n < 2 then 1 else add(c(k)*c(n-1-k), k=0..n-1) fi end: c(20);', '6564120420'],
      ['h := proc(n) option remember; if n <= 0 then 0 else h(h(n-1)) + 1 fi end: h(10);', '10'],
      [
        'p := proc(n) option remember; if n < 2 then 1 else p(n-1) fi end;',
        'proc(n) if n<2 then 1; else p(n-1); fi  end proc',
      ],
      ['7: forget(fib): % + 1;', '8'],
      // zero também se guarda
      ['z := proc(n) option remember; if n = 0 then 0 else z(n-1) fi end: z(40), z(40);', '0,0'],
      ['v := proc(n) option remember; if n < 1 then 1, 2 else v(n-1) fi end: [v(3), v(3)];', '[1,2,1,2]'],
      ['m := proc(n) option remember; m(n-1) + m(n-2) end: m(0) := 0: m(1) := 1: m(0), m(1), m(30);', '0,1,832040'],
      [`${FIB} fib(1) := 2: fib(0) := 2: fib(10);`, '178'],
      // como no Maple, o forget leva também as entradas dadas à mão
      [`${FIB} fib(1) := 2: fib(0) := 2: forget(fib): fib(10);`, '55'],
      [`${FIB} L := [fib]: L[1](30);`, '832040'],
      [
        'r := proc(n) option remember; if n < 2 then 1 else n*r(r(1)*n-1) fi end;',
        'proc(n) if n<2 then 1; else n*r(r(1) *n-1); fi  end proc',
      ],
    ],
    note: 'só as chamadas do procedimento a ele mesmo são guardadas; forget esvazia as tabelas de todos',
  },
];
