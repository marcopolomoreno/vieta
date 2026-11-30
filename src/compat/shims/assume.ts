/**
 * Hipóteses sobre símbolos: `assume`, `additionally`, `about` e `is`. O Giac tem o `assume`, mas
 * mostra o nome como resultado, aceita uma hipótese por chamada, não conhece os tipos do Maple
 * (`positive`, `posint`, `RealRange`…), apaga o valor de um nome atribuído e o `about` devolve a
 * estrutura interna dele, que o TypeScript descreve como o Maple (`describeAssumption`).
 */
import { listItems, matchGroup, skipBlank, tokenize } from '../tokens';
import { HELPER_PREFIX, type Shim } from './types';

const P = HELPER_PREFIX;

const CONSTANTS = new Set(['Pi', 'infinity', 'I', 'and', 'or', 'not', 'true', 'false']);

/** O primeiro símbolo da hipótese (não uma função nem uma constante): é dele que ela fala. */
function subject(code: string): string | null {
  const tokens = tokenize(code);
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.kind !== 'name' || CONSTANTS.has(t.text) || tokens[skipBlank(tokens, i + 1)]?.text === '(') continue;
    return t.text;
  }
  return null;
}

/** `x` com a propriedade do Maple, como argumentos do `assume` do Giac; `null` se não conhecemos. */
function property(x: string, type: string): string[] | null {
  const simple = new Map([
    ['positive', [`${x}>0`]],
    ['negative', [`${x}<0`]],
    ['nonneg', [`${x}>=0`]],
    ['nonnegative', [`${x}>=0`]],
    ['nonpositive', [`${x}<=0`]],
    ['integer', [`${x},integer`]],
    ['posint', [`${x},integer`, `${x}>0`]],
    ['nonnegint', [`${x},integer`, `${x}>=0`]],
    ['negint', [`${x},integer`, `${x}<0`]],
    ['real', [`${x},real`]],
    ['rational', [`${x},rational`]],
    ['complex', [`${x},complex`]],
  ]);
  const known = simple.get(type);
  if (known) return known;
  const range = /^RealRange\s*(\([^]*\))$/.exec(type);
  if (!range) return null;
  const bounds = argumentsOf(range[1]);
  if (bounds.length !== 2) return null;
  const out = bounds.flatMap((bound, k) => {
    const open = /^Open\s*\(([^]*)\)$/.exec(bound);
    const value = (open ? open[1] : bound).trim();
    if (/^[+-]?\s*infinity$|^plus_inf$|^minus_inf$/.test(value)) return [];
    return [`${x}${k === 0 ? '>' : '<'}${open ? '' : '='}${value}`];
  });
  return out.length > 0 ? out : [`${x},real`];
}

/** `(a, b)` → ['a', 'b']. */
function argumentsOf(parenthesized: string): string[] {
  const tokens = tokenize(parenthesized);
  const g = matchGroup(tokens, 0);
  return g ? g.args.map(([a, b]) => tokens.slice(a, b).map((t) => t.text).join('').trim()) : [];
}

const NAME = /^\s*[A-Za-z_]\w*\s*$/;
/** `x::tipo` (o tipo às vezes entre aspas): o nome e o tipo. */
const TYPED = /^\s*([A-Za-z_]\w*)\s*::\s*'*([^]+?)'*\s*$/;

/**
 * `assume(a>0, n::posint)` → uma chamada ao Giac por hipótese, a segunda sobre o mesmo nome já
 * como `additionally`. Um nome com valor fica como está (o `assume` do Giac apagaria o valor).
 */
/** Uma hipótese para o Giac e o nome de que ela fala. */
export interface Fact {
  name: string | null;
  fact: string;
}

/** Os argumentos de um `assume` como hipóteses do Giac; `null` com um tipo que não conhecemos. */
export function factsOf(args: readonly string[]): Fact[] | null {
  // assume(x, tipo): o segundo argumento não é uma hipótese por si
  const pair = args.length === 2 && NAME.test(args[0]) && !/[<>=]|::/.test(args[1]);
  const facts: Fact[] = [];
  for (const arg of pair ? [`${args[0]}::${args[1]}`] : args) {
    const m = TYPED.exec(arg);
    if (!m) facts.push({ name: subject(arg), fact: arg.trim() });
    else {
      const known = property(m[1], m[2]);
      if (!known) return null;
      facts.push(...known.map((fact) => ({ name: m[1], fact })));
    }
  }
  return facts;
}

function assumption(first: 'assume' | 'additionally') {
  return (args: string[]): string | null => {
    const facts = factsOf(args);
    if (!facts || facts.length === 0) return null;
    const seen = new Set<string>();
    const calls = facts.map(({ name, fact }) => {
      const fn = name && seen.has(name) ? 'additionally' : first;
      if (!name) return `${fn}(${fact})`;
      seen.add(name);
      return `ifte(type(${name})==DOM_IDENT,${fn}(${fact}),0)`;
    });
    return `${P}quiet([${calls.join(',')}])`;
  };
}

export const ASSUME: Shim[] = [
  {
    maple: 'assume',
    call: assumption('assume'),
    define: `${P}quiet := proc(${P}vl) NULL end proc;`,
    examples: [
      ['assume(a>0): sqrt(a^2), abs(a);', 'a,a'],
      ['assume(w, positive): int(exp(-w*x), x=0..infinity);', '1/w'],
      ['assume(n::integer): sin(n*Pi);', '0'],
      ['assume(b>0, b<1): is(b<2), is(b>0), is(b<0);', 'true,true,false'],
      ['x := 3: assume(x>0): x;', '3'],
    ],
    note: 'o nome não ganha o til (a~) na saída',
  },
  {
    maple: 'additionally',
    call: assumption('additionally'),
    examples: [['assume(a>0): additionally(a<1): is(a<2), is(a>1/2);', 'true,FAIL']],
  },
  {
    maple: 'about',
    call: (args) => (args.length === 1 ? `${P}emit(["about",${JSON.stringify(args[0].trim())},about(${args[0]})])` : null),
    examples: [['assume(a>0): about(a);', 'a:\n  is assumed to be: RealRange(Open(0),infinity)']],
  },
  {
    maple: 'is',
    // true ou false quando o Giac decide; senão FAIL (o Maple costuma dizer false)
    call: (args) => {
      if (args.length === 1) return `${P}is(${args[0]})`;
      if (args.length !== 2) return null;
      const x = args[0].trim();
      if (args[1].trim() === 'integer') return `${P}isint(${x})`;
      const facts = property(x, args[1].trim());
      return facts && facts.length === 1 && !facts[0].includes(',') ? `${P}is(${facts[0]})` : null;
    },
    define: `${P}is := proc(${P}vr) local ${P}txt; ${P}txt := string(${P}vr);
        if ${P}txt = "true" then return true fi; if ${P}txt = "false" then return false fi; FAIL end proc;
      ${P}isint := proc(${P}vx) if type(${P}vx) = DOM_INT then return true fi;
        if inString(string(about(${P}vx)), "assume[integer") > 0 then return true fi; FAIL end proc;`,
    examples: [['assume(n, integer): is(n, integer), is(3, integer), is(m, integer);', 'true,true,FAIL'], ['is(2>1), is(z>0);', 'true,FAIL']],
    note: 'o Maple responde false onde aqui sai FAIL (o Giac não decidiu)',
  },
];

const TYPE_NAMES: Record<string, string> = { double: 'real', integer: 'integer', rational: 'rational', complex: 'complex' };

/**
 * A resposta do `about` do Giac (`assume[[],[line[0,+infinity]],[0]]`: tipo, intervalos e
 * pontos excluídos) em palavras do Maple; `null` se não há hipótese. `translate` desfaz nos
 * valores as trocas de nomes (o infinito já sai escrito como no Maple).
 */
export function describeAssumption(raw: string, translate: (value: string) => string = (v) => v): string | null {
  if (!raw.startsWith('assume[')) return null;
  const [kind, ranges, excluded] = listItems(raw.slice('assume'.length));
  const parts: string[] = [];
  if (!kind.startsWith('[')) parts.push(TYPE_NAMES[kind] ?? kind);
  const out = excluded?.startsWith('[') ? listItems(excluded) : [];
  const ends = new Set<string>();
  const intervals = (ranges?.startsWith('[') ? listItems(ranges) : []).map((r) => {
    const [lo, hi] = listItems(r.replace(/^line/, ''));
    const bound = (v: string) => {
      ends.add(v);
      if (v === '+infinity') return 'infinity';
      if (v === '-infinity') return v;
      return out.includes(v) ? `Open(${translate(v)})` : translate(v);
    };
    return lo === '-infinity' && hi === '+infinity' ? null : `RealRange(${bound(lo)},${bound(hi)})`;
  });
  const bounded = intervals.filter((r): r is string => r !== null);
  if (bounded.length > 1) parts.push(`OrProp(${bounded.join(',')})`);
  else if (bounded.length === 1) parts.push(bounded[0]);
  else if (intervals.length > 0 && parts.length === 0) parts.push('real');
  parts.push(...out.filter((p) => !ends.has(p)).map((p) => `Non(${translate(p)})`));
  if (parts.length === 0) return null;
  return parts.length === 1 ? parts[0] : `AndProp(${parts.join(',')})`;
}
