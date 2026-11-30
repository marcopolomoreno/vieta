/**
 * `type`, `whattype`, `select`, `remove`, `ormap` e `andmap`. O Giac tem um `type` de um
 * argumento só (`type(x, name)` devolvia "vector"), não tem `ormap`/`andmap`, e o `select` com
 * uma função da biblioteca não escolhia nada (`select(isprime, L)` dava a lista vazia).
 *
 * O tipo do Maple é lido pelo TypeScript e vai ao Giac como lista de alternativas: um número
 * (a linha em `ATOMS`) ou `[0, alternativas]` / `[2, alternativas]` para lista e conjunto com o
 * tipo dos elementos (0 e 2 são os `subtype` do Giac). Números em vez de nomes: um texto dentro
 * de um `add` fazia o Giac reclamar.
 */
import { listItems, matchGroup, skipBlank, tokenize } from '../tokens';
import { HELPER_PREFIX as P, type Shim } from './types';

const V = `${P}ve`;
/** Operação no topo de `calc_ve`, como texto (`"'+'"`); vazio se não é uma expressão. */
const T = `${P}vt`;
const top = (...ops: string[]) => ops.map((op) => `${T} = "'${op}'"`).join(' or ');

const INTEGER = `type(${V}) = DOM_INT and subtype(${V}) <> 6`;
const NUMERIC = `${P}isnum(${V}) = 1`;
/** Condição sobre um número: sem o `if` por fora, o Giac tentaria comparar um símbolo. */
const when = (guard: string, test: string) => `if ${guard} then if ${test} then return true fi fi; return false`;
const is = (test: string) => `if ${test} then return true fi; return false`;
const NOT_CALLS = ['+', '*', '^', 'inv', '-', '=', '>', '>=', ' .. ', 'at', 'and', 'or', 'not', 'id'];

/** Nome do tipo no Maple (os nomes que valem o mesmo, juntos) → corpo do teste em Giac. */
const ATOMS: [string[], string][] = [
  [['anything'], 'return true'],
  [['integer'], is(INTEGER)],
  [['posint'], when(INTEGER, `${V} > 0`)],
  [['negint'], when(INTEGER, `${V} < 0`)],
  [['nonnegint'], when(INTEGER, `${V} >= 0`)],
  [['nonposint'], when(INTEGER, `${V} <= 0`)],
  [['even'], when(INTEGER, `irem(${V}, 2) = 0`)],
  [['odd'], when(INTEGER, `irem(${V}, 2) <> 0`)],
  [['prime', 'primeint'], when(INTEGER, `${V} > 1 and isprime(${V})`)],
  [['fraction'], is(`type(${V}) = DOM_RAT`)],
  [['rational'], is(`(${INTEGER}) or type(${V}) = DOM_RAT`)],
  [['float'], is(`type(${V}) = DOM_FLOAT`)],
  [['numeric', 'extended_numeric'], is(NUMERIC)],
  [['positive'], when(NUMERIC, `${V} > 0`)],
  [['negative'], when(NUMERIC, `${V} < 0`)],
  [['nonneg'], when(NUMERIC, `${V} >= 0`)],
  [['constant', 'complex', 'complexcons'], is(`${P}iscons(${V}) = 1`)],
  [['realcons'], when(`${P}iscons(${V}) = 1`, `string(im(evalf(${V}))) = "0" or string(im(evalf(${V}))) = "0.0"`)],
  [['symbol'], is(`type(${V}) = DOM_IDENT and contains(string(${V}), "[") = 0`)],
  [['name'], is(`type(${V}) = DOM_IDENT or ${top('at')}`)],
  [['indexed'], is(`${top('at')} or (type(${V}) = DOM_IDENT and contains(string(${V}), "[") > 0)`)],
  [['string'], is(`type(${V}) = DOM_STRING`)],
  [['list'], when(`type(${V}) = DOM_LIST`, `subtype(${V}) = 0`)],
  [['set'], when(`type(${V}) = DOM_LIST`, `subtype(${V}) = 2`)],
  [['table'], is(`type(${V}) = DOM_MAP`)],
  [['procedure'], is(`type(${V}) = DOM_FUNC`)],
  [['matrix', 'Matrix'], is(`${P}ismat(${V}) = 1`)],
  [['vector', 'Vector'], is(`${P}isvec(${V}) = 1`)],
  [['`+`'], is(top('+'))],
  [['`*`'], is(`${top('*')} or ${top('-')}`)],
  [['`^`'], is(`${top('^')} or ${top('inv')}`)],
  [['`=`', 'equation'], is(top('='))],
  [['`<`'], is(top('>'))],
  [['`<=`'], is(top('>='))],
  [['relation'], is(`${top('=', '>', '>=')} or ${T} = "'!='"`)],
  [['boolean'], is(`(type(${V}) = DOM_INT and subtype(${V}) = 6) or ${V} = FAIL or ${top('=', '>', '>=')}`)],
  [['range', '`..`'], is(top(' .. '))],
  [['function'], is(`${T} <> "" and not (${top(...NOT_CALLS)} or ${top(' union ')})`)],
  [['algebraic'], is(`${P}isalg(${V}) = 1`)],
  [['polynom'], is(`${P}ispoly(${V}) = 1`)],
];

/** Como o tipo pode chegar aqui depois do pré-processador (`list` entre aspas, `` `+` `` já trocado). */
const ALIASES = new Map<string, string>();
const CODES = new Map(ATOMS.flatMap(([names], i) => names.map((n): [string, number] => [n, i + 1])));

/** Os operadores e o `function` do Maple, com o nome que levam no Giac. */
const OPERATORS: [string, string][] = [
  ['`+`', `${P}wplus`], ['`*`', `${P}wtimes`], ['`^`', `${P}wpower`], ['`=`', `${P}wequal`], ['`<`', `${P}wless`],
  ['`<=`', `${P}wlesseq`], ['`<>`', `${P}wdiff`], ['`..`', `${P}wrange`], ['`and`', `${P}wand`], ['`or`', `${P}wor`],
  ['`not`', `${P}wnot`], ['function', `${P}wfunction`],
];
for (const [maple, giac] of OPERATORS) ALIASES.set(giac, maple);

/** O texto de um tipo do Maple em alternativas do Giac; `null` se não o conhecemos. */
function typeCode(spec: string): string[] | null {
  const text = spec.trim().replace(/^'+([\s\S]*?)'+$/, '$1').trim();
  if (text.startsWith('{')) {
    const parts = listItems(text).map(typeCode);
    return parts.every((p) => p !== null) && parts.length > 0 ? parts.flat() : null;
  }
  const atom = CODES.get(ALIASES.get(text) ?? text);
  if (atom !== undefined) return [String(atom)];
  // list(integer), set(name)
  const tokens = tokenize(text);
  const open = skipBlank(tokens, 1);
  const kind = tokens[0]?.text === 'list' ? 0 : tokens[0]?.text === 'set' ? 2 : null;
  const group = tokens[open]?.text === '(' ? matchGroup(tokens, open) : null;
  if (kind === null || !group || group.args.length !== 1 || skipBlank(tokens, group.close + 1) < tokens.length) return null;
  const inner = typeCode(tokens.slice(...group.args[0]).map((t) => t.text).join(''));
  return inner ? [`[${kind},[${inner.join(',')}]]`] : null;
}

/** `type(e, t)` já traduzido; um tipo desconhecido dá erro em vez de uma resposta errada. */
function typeTest(value: string, spec: string): string {
  const code = typeCode(spec);
  return code ? `${P}type(${value},[${code.join(',')}])` : `${P}notype(${JSON.stringify(spec.trim())})`;
}

const TYPE_DEFINE = `${P}top := proc(${V}) if type(${V}) <> DOM_SYMBOLIC then return "" fi; string(sommet(${V})) end proc;
  ${P}isnum := proc(${V}) if ${INTEGER} then return 1 fi; if type(${V}) = DOM_RAT or type(${V}) = DOM_FLOAT then return 1 fi; 0 end proc;
  ${P}iscons := proc(${V}) if type(${V}) = DOM_LIST or type(${V}) = DOM_STRING or type(${V}) = DOM_FUNC or type(${V}) = DOM_MAP then return 0 fi;
    if type(${V}) = DOM_INT then if subtype(${V}) = 6 then return 0 fi fi;
    if size(lname(${V})) > 0 then return 0 fi; 1 end proc;
  ${P}isalg := proc(${V}) local ${T};
    if type(${V}) = DOM_LIST or type(${V}) = DOM_STRING or type(${V}) = DOM_FUNC or type(${V}) = DOM_MAP then return 0 fi;
    ${T} := ${P}top(${V});
    if ${top('=', '>', '>=', ' .. ', 'and', 'or', 'not')} then return 0 fi; 1 end proc;
  ${P}ispoly := proc(${V}) local ${P}vk, ${P}vs;
    if ${P}isalg(${V}) = 0 then return 0 fi;
    ${P}vs := lvar(${V});
    for ${P}vk from 1 to size(${P}vs) do if type(${P}vs[${P}vk]) <> DOM_IDENT then return 0 fi od;
    if size(lname(denom(${V}))) > 0 then return 0 fi; 1 end proc;
  ${P}ismat := proc(${V}) local ${P}vk, ${P}vn;
    if type(${V}) <> DOM_LIST then return 0 fi;
    if subtype(${V}) = 2 or size(${V}) = 0 then return 0 fi;
    for ${P}vk from 1 to size(${V}) do
      if type(${V}[${P}vk]) <> DOM_LIST then return 0 fi;
      if ${P}vk = 1 then ${P}vn := size(${V}[1]) fi;
      if size(${V}[${P}vk]) <> ${P}vn or ${P}vn = 0 then return 0 fi
    od; 1 end proc;
  ${P}isvec := proc(${V}) local ${P}vk;
    if type(${V}) <> DOM_LIST then return 0 fi;
    if subtype(${V}) = 2 then return 0 fi;
    for ${P}vk from 1 to size(${V}) do if type(${V}[${P}vk]) = DOM_LIST then return 0 fi od; 1 end proc;
  ${P}isa := proc(${V}, ${P}vc) local ${T}; ${T} := ${P}top(${V});
    ${ATOMS.map(([, body], i) => `if ${P}vc = ${i + 1} then ${body} fi;`).join('\n    ')}
    false end proc;
  ${P}type := proc(${V}, ${P}va) local ${P}vk, ${P}vj, ${P}vc, ${P}vok, ${P}vq;
    for ${P}vk from 1 to size(${P}va) do
      ${P}vc := ${P}va[${P}vk];
      if type(${P}vc) == DOM_LIST then
        if type(${V}) == DOM_LIST then
          if subtype(${V}) = ${P}vc[1] then
            ${P}vok := 1;
            ${P}vq := eval(${V});
            for ${P}vj from 1 to size(${P}vq) do if not ${P}type(${P}vq[${P}vj], ${P}vc[2]) then ${P}vok := 0 fi od;
            if ${P}vok = 1 then return true fi
          fi
        fi
      else
        if ${P}isa(${V}, ${P}vc) then return true fi
      fi
    od; false end proc;
  ${P}notype := proc(${P}vs) error(cat("(in type) unsupported type: ", ${P}vs)) end proc;`;

const PLAIN_NAMES: [string, string][] = [
  [`type(${V}) = DOM_RAT`, 'fraction'], [`type(${V}) = DOM_FLOAT`, 'float'], [`type(${V}) = DOM_COMPLEX`, 'complex'],
  [`type(${V}) = DOM_STRING`, 'string'], [`type(${V}) = DOM_MAP`, 'table'], [`type(${V}) = DOM_FUNC`, 'procedure'],
];

const WHATTYPE_DEFINE = `${P}whattype := proc(${P}vl) local ${V}, ${T};
    if size(${P}vl) <> 1 then return expr("exprseq") fi;
    ${V} := ${P}vl[1];
    if type(${V}) = DOM_INT then if subtype(${V}) = 6 then return expr("symbol") fi fi;
    if string(${V}) = "+infinity" or string(${V}) = "infinity" then return expr("symbol") fi;
    if ${INTEGER} then return expr("integer") fi;
    ${PLAIN_NAMES.map(([test, name]) => `if ${test} then return expr("${name}") fi;`).join('\n    ')}
    if type(${V}) = DOM_IDENT then
      if contains(string(${V}), "[") > 0 then return expr("indexed") fi; return expr("symbol") fi;
    if type(${V}) = DOM_LIST then
      if subtype(${V}) = 2 then return expr("set") fi;
      if subtype(${V}) = 1 then return expr("exprseq") fi;
      # os subtipos das matrizes e dos vetores do linalg
      if subtype(${V}) = 11 or subtype(${V}) = -1 then return expr("array") fi;
      return expr("list") fi;
    ${T} := ${P}top(${V});
    ${[
      [['+'], 'wplus'], [['*', '-'], 'wtimes'], [['^', 'inv'], 'wpower'], [['='], 'wequal'], [['>'], 'wless'], [['>='], 'wlesseq'],
      [['!='], 'wdiff'], [[' .. '], 'wrange'], [['and'], 'wand'], [['or'], 'wor'], [['not'], 'wnot'],
    ].map(([ops, name]) => `if ${top(...(ops as string[]))} then return ${P}${name as string} fi;`).join('\n    ')}
    if ${top('at')} then return expr("indexed") fi;
    if ${T} = "" then return expr("symbol") fi;
    ${P}wfunction end proc;`;

/**
 * Os auxiliares de `select`/`remove` (`calc_vkeep` = 1 escolhe os verdadeiros) e de
 * `ormap`/`andmap` (`calc_vstop`: o valor que encerra a busca). A função recebe o elemento e os
 * argumentos que sobraram.
 */
const SELECT_DEFINE = `${P}holds := proc(${P}vf, ${P}vx, ${P}va) local ${P}hr, ${P}hs;
    if size(${P}va) = 0 then ${P}hr := ${P}vf(${P}vx)
    elif size(${P}va) = 1 then ${P}hr := ${P}vf(${P}vx, ${P}va[1])
    elif size(${P}va) = 2 then ${P}hr := ${P}vf(${P}vx, ${P}va[1], ${P}va[2])
    else ${P}hr := ${P}vf(${P}vx, ${P}va[1], ${P}va[2], ${P}va[3]) fi;
    ${P}hs := string(${P}hr);
    if ${P}hs = "true" or ${P}hs = "1" then return 1 fi;
    if ${P}hs = "false" or ${P}hs = "0" or ${P}hs = "FAIL" then return 0 fi;
    error("cannot determine if this expression is true or false") end proc;
  ${P}operands := proc(${P}oe) if type(${P}oe) == DOM_SYMBOLIC then return [op(${P}oe)] fi;
    # um [seq(...)] passado direto chega com a sequência ainda dentro: o eval a desfaz
    if type(${P}oe) == DOM_LIST then return eval(${P}oe) fi; [${P}oe] end proc;
  ${P}select := proc(${P}vf, ${V}, ${P}va, ${P}vkeep) local ${P}sl, ${P}sr, ${P}sk, ${T};
    ${T} := ${P}top(${V});
    if not (type(${V}) == DOM_LIST or ${top('+', '*')}) then error("(in select) expected a list, set, sum or product") fi;
    ${P}sl := ${P}operands(${V});
    ${P}sr := [];
    for ${P}sk from 1 to size(${P}sl) do
      if ${P}holds(${P}vf, ${P}sl[${P}sk], ${P}va) = ${P}vkeep then ${P}sr := append(${P}sr, ${P}sl[${P}sk]) fi
    od;
    if type(${V}) == DOM_LIST then
      if subtype(${V}) = 2 then return {op(${P}sr)} fi;
      return ${P}sr fi;
    if ${top('+')} then ${P}sl := 0; for ${P}sk from 1 to size(${P}sr) do ${P}sl := ${P}sl + ${P}sr[${P}sk] od
    else ${P}sl := 1; for ${P}sk from 1 to size(${P}sr) do ${P}sl := ${P}sl * ${P}sr[${P}sk] od fi;
    ${P}sl end proc;
  ${P}ormap := proc(${P}vf, ${V}, ${P}va, ${P}vstop) local ${P}ml, ${P}mk;
    ${P}ml := ${P}operands(${V});
    for ${P}mk from 1 to size(${P}ml) do
      if ${P}holds(${P}vf, ${P}ml[${P}mk], ${P}va) = ${P}vstop then if ${P}vstop = 1 then return true else return false fi fi
    od;
    if ${P}vstop = 1 then return false fi; true end proc;`;

/** `select(f, L, extra…)` → auxiliar; com `type`, o tipo é traduzido aqui. */
function choosing(helper: 'select' | 'ormap', flag: 0 | 1) {
  return (args: string[]): string | null => {
    if (args.length < 2 || args.length > 5) return null;
    const [f, list, ...extra] = args;
    if (f.trim() === 'type' && extra.length === 1) {
      const code = typeCode(extra[0]);
      if (!code) return `${P}notype(${JSON.stringify(extra[0].trim())})`;
      return `${P}${helper}(${P}type,${list},[[${code.join(',')}]],${flag})`;
    }
    return `${P}${helper}(${f},${list},[${extra.join(',')}],${flag})`;
  };
}

export const PREDICATES: Shim[] = [
  {
    maple: 'type',
    call: (a) => (a.length === 2 ? typeTest(a[0], a[1]) : null),
    define: TYPE_DEFINE,
    examples: [
      ['type(3, posint), type(-3, posint), type(x, posint), type(0, nonnegint), type(-2, negint);', 'true,false,false,true,true'],
      ['type(x, name), type(x+1, name), type(a[1], name), type(x, symbol), type(a[1], indexed);', 'true,false,true,true,true'],
      ['type(3/4, fraction), type(3, rational), type(1.5, float), type(1.5, integer), type(true, integer);', 'true,true,true,false,false'],
      ['type([1,2], list), type([1,2], list(integer)), type([1,x], list(integer)), type({1,2}, set), type({1,2}, list);', 'true,true,false,true,false'],
      ['type(x+1, `+`), type(2*x, `*`), type(x^2, `^`), type(x=1, `=`), type(x<1, `<`), type(1..2, range);', 'true,true,true,true,true,true'],
      ['type(x, {name, integer}), type(2.5, {name, integer}), type(2.5, numeric);', 'true,false,true'],
      ['type(f(x), function), type(sin(x), function), type(x+1, function), type(x->x, procedure);', 'true,true,false,true'],
      ['type(Pi, constant), type(sqrt(2)+1, realcons), type(x, constant), type(x^2+1, polynom), type(sin(x), polynom);', 'true,true,false,true,false'],
      ['type(4, even), type(3, odd), type(7, prime), type(x, even), type("a", string);', 'true,true,true,false,true'],
      ['if type(5, integer) then 1 else 0 fi;', '1'],
      ['type([seq(k, k=1..3)], list(integer));', 'true'],
      ['k := 0: for j in [1, x, 2.5, 3] do if type(j, integer) then k := k + j fi od: k;', '4'],
      ['type(3, nothing);', 'ERRO: Error, (in type) unsupported type: nothing'],
    ],
    note: 'só os tipos mais comuns; os outros dão erro',
  },
  {
    maple: 'whattype',
    call: (a) => (a.length >= 1 ? `${P}whattype([${a.join(',')}])` : null),
    define: WHATTYPE_DEFINE,
    examples: [
      ['whattype(1), whattype(1/2), whattype(1.5), whattype(x), whattype(a[1]);', 'integer,fraction,float,symbol,indexed'],
      ['whattype([1]), whattype({1}), whattype("a"), whattype(x->x), whattype(f(x));', 'list,set,string,procedure,function'],
      ['whattype(x+y), whattype(x*y), whattype(x^2), whattype(x=1), whattype(x<1), whattype(1..2);', '`+`,`*`,`^`,`=`,`<`,`..`'],
      ['if whattype(x+y) = `+` then 1 else 0 fi;', '1'],
      ['if whattype(1.5) = float and whattype(f(x)) = function then 1 else 0 fi;', '1'],
      ['whattype(1, 2), whattype(true), whattype(infinity), whattype(matrix([[1]]));', 'exprseq,symbol,symbol,array'],
    ],
  },
  {
    maple: 'select',
    call: choosing('select', 1),
    define: SELECT_DEFINE,
    examples: [
      ['select(isprime, [1,2,3,4,5]);', '[2,3,5]'],
      ['select(x -> x > 2, {1,2,3,4});', '{3,4}'],
      ['select(has, x*y + z + x, x);', 'x*y+x'],
      ['select(type, [1, x, 2.5, 3], integer);', '[1,3]'],
      ['x := 3: select(k -> k < x, [1,5,2]);', '[1,2]'],
      ['select(isprime, [seq(k, k=1..10)]), select(isprime, [$1..4]);', '[2,3,5,7],[2,3]'],
    ],
  },
  {
    maple: 'remove',
    call: choosing('select', 0),
    examples: [
      ['remove(isprime, [1,2,3,4,5]);', '[1,4]'],
      ['remove(type, [1,2,3,4], even);', '[1,3]'],
      ['remove(has, x*y + z + x, x);', 'z'],
    ],
  },
  {
    maple: 'ormap',
    call: choosing('ormap', 1),
    examples: [['ormap(isprime, [4,5]), ormap(isprime, [4,6]), ormap(type, [x,2], integer);', 'true,false,true']],
  },
  {
    maple: 'andmap',
    call: choosing('ormap', 0),
    examples: [['andmap(isprime, [2,3]), andmap(isprime, [2,4]), andmap(k -> k > 0, []);', 'true,false,true']],
  },
  // os operadores entre crases (`whattype(e) = `+``) e `function`, palavra reservada no Giac
  ...OPERATORS.map(([maple, giac]): Shim => ({
    maple,
    giac,
    ...(maple === '`+`' ? { call: (a: string[]) => (a.length > 1 ? `((${a.join(')+(')}))` : null) } : {}),
    ...(maple === '`*`' ? { call: (a: string[]) => (a.length > 1 ? `((${a.join(')*(')}))` : null) } : {}),
    examples: maple === '`+`' ? [['`+`(1, 2, x);', 'x+3']] : maple === '`*`' ? [['`*`(2, 3, x);', '6*x']] : [],
  })),
];
