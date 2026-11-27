/**
 * `dsolve` simbólico no formato do Maple: devolve `x(t) = ...` (para `rhs` funcionar) e aceita
 * condições iniciais `x(0)=a`, `D(x)(0)=b`, `(D@@2)(x)(0)=c`, que o Giac 1.9 não entende.
 * O auxiliar resolve a solução geral, impõe as condições e acha as constantes.
 * Ainda não: sistemas simbólicos (o Giac não resolve). `numeric` fica em `plots.ts`.
 */
import { listItems } from '../tokens';
import { HELPER_PREFIX, type Shim } from './types';

const P = HELPER_PREFIX;
const NAME = '[A-Za-z_][A-Za-z0-9_]*';

/** Condição inicial: [ordem da derivada, ponto, valor], ou null se for uma equação. */
function initialCondition(item: string, f: string): [number, string, string] | null {
  const eq = splitEquation(item);
  if (!eq) return null;
  const [lhs, rhs] = eq;
  const point = (rest: string) => /^\((.*)\)$/s.exec(rest.trim())?.[1];
  const forms: [RegExp, (m: RegExpExecArray) => number][] = [
    [new RegExp(`^${f}\\s*(\\(.*\\))$`, 's'), () => 0],
    [new RegExp(`^D\\s*\\(\\s*${f}\\s*\\)\\s*(\\(.*\\))$`, 's'), () => 1],
    [new RegExp(`^D\\s*\\(\\s*D\\s*\\(\\s*${f}\\s*\\)\\s*\\)\\s*(\\(.*\\))$`, 's'), () => 2],
    [new RegExp(`^\\(\\s*D\\s*@@\\s*(\\d+)\\s*\\)\\s*\\(\\s*${f}\\s*\\)\\s*(\\(.*\\))$`, 's'), (m) => Number(m[1])],
  ];
  for (const [re, order] of forms) {
    const m = re.exec(lhs.trim());
    if (!m) continue;
    const at = point(m[m.length - 1]);
    if (at === undefined) continue;
    return [order(m), at, rhs.trim()];
  }
  return null;
}

/** `a = b` no nível de cima (sem confundir com `<=`, `>=`, `:=`). */
function splitEquation(s: string): [string, string] | null {
  let depth = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if ('([{'.includes(c)) depth++;
    else if (')]}'.includes(c)) depth--;
    else if (c === '=' && depth === 0 && !'<>:'.includes(s[i - 1] ?? '')) return [s.slice(0, i), s.slice(i + 1)];
  }
  return null;
}

/** `numeric`, `type=numeric`; `output=listprocedure`. Outras opções (method=…) são ignoradas. */
function numericOptions(opts: string[]): { numeric: boolean; listproc: boolean } {
  const flat = opts.map((o) => o.replace(/\s+/g, ''));
  return {
    numeric: flat.some((o) => o === 'numeric' || o === 'type=numeric'),
    listproc: flat.some((o) => o === 'output=listprocedure'),
  };
}

/** dsolve(sistema, funções, numeric): sistema de 1ª ordem resolvido pelo odesolve do Giac. */
function dsolveNumeric(args: string[], listproc: boolean): string | null {
  const unknowns = listItems(args[1]);
  const fs: string[] = [];
  let t = '';
  for (const u of unknowns) {
    const m = new RegExp(`^(${NAME})\\s*\\(\\s*(${NAME})\\s*\\)$`).exec(u);
    if (!m || (t && m[2] !== t)) return null;
    fs.push(m[1]);
    t = m[2];
  }
  if (fs.length === 0) return null;
  const eqs: string[] = [];
  const ics: string[] = [];
  for (const item of listItems(args[0])) {
    const j = fs.findIndex((f) => initialCondition(item, f));
    if (j >= 0) {
      const [order, at, value] = initialCondition(item, fs[j])!;
      ics.push(`[${j + 1},${order},${at},${value}]`);
    } else eqs.push(item);
  }
  return `${P}dsnum([${eqs.join(',')}],[${fs.join(',')}],${t},[${ics.join(',')}],${listproc ? 1 : 0})`;
}

function dsolve(args: string[]): string | null {
  if (args.length > 2) {
    const o = numericOptions(args.slice(2));
    return o.numeric ? dsolveNumeric(args, o.listproc) : null; // method=…: deixa com o Giac
  }
  if (args.length !== 2) return null;
  const unknown = new RegExp(`^\\s*(${NAME})\\s*\\(\\s*(${NAME})\\s*\\)\\s*$`).exec(args[1]);
  if (!unknown) return null; // sistema ({x(t), v(t)}) ou forma que não sabemos tratar
  const [, f, t] = unknown;
  const eqs: string[] = [];
  const ics: string[] = [];
  for (const item of listItems(args[0])) {
    const ic = initialCondition(item, f);
    if (ic) ics.push(`[${ic.join(',')}]`);
    else eqs.push(item);
  }
  if (eqs.length !== 1) return null;
  // o dsolve do Giac recusa variáveis que são parâmetros de proc: chamado fora do auxiliar
  return `${f}(${t})=${P}dsolve(dsolve(${eqs[0]},${f}(${t})),${eqs[0]},${t},[${ics.join(',')}])`;
}

/** Constantes de integração: c_0, c_1… no Giac; _C1, _C2… no Maple. */
const CONSTANTS: Shim[] = Array.from({ length: 9 }, (_, k) => ({
  maple: `_C${k + 1}`,
  giac: `c_${k}`,
  examples: [],
}));

export const DSOLVE: Shim[] = [
  {
    maple: 'dsolve',
    call: dsolve,
    // recebe a solução geral g já calculada e impõe as condições iniciais
    define: `${P}dsolve := proc(g0, eq, t, ics) local g, e, k, conds, cs, s;
      g := g0;
      if type(g)==DOM_LIST and size(g) = 0 then error "unable to solve the ODE" fi;
      if size(ics) > 0 then
        conds := [];
        for k from 1 to nops(ics) do
          if ics[k][1] == 0 then e := g else e := diff(g, t, ics[k][1]) fi;
          conds := [op(conds), subs(t = ics[k][2], e) = ics[k][3]];
        od;
        cs := [op({op(lname(g))} minus {op(lname(eq)), t})];
        s := solve(conds, cs);
        if size(s) = 0 then error "the initial conditions cannot be satisfied" fi;
        if type(s[1], vector) then s := s[1] fi;
        g := subs(s, g);
        # com floats, normal junta os coeficientes (simplify deixa 49.0*t^2*0.1)
        if string(exact(g)) <> string(g) then g := normal(g) else g := simplify(g) fi;
      fi;
      g end proc`,
    examples: [
      ['dsolve(diff(y(x),x)=y(x), y(x));', 'y(x)=(_C1*exp(x))'],
      ['dsolve({diff(x(t),t,t)+x(t)=0, x(0)=0, D(x)(0)=1}, x(t));', 'x(t)=(sin(t))'],
      ['dsolve({diff(x(t),t,t)=-x(t), x(0)=1, (D@@1)(x)(0)=0}, x(t));', 'x(t)=(cos(t))'],
      ['s := dsolve({diff(x(t),t)=-2*x(t), x(0)=3}, x(t)): rhs(s);', '3*exp(-2*t)'],
      ['dsolve({diff(x(t),t$2)=-9.8, x(0)=10, D(x)(0)=0}, x(t));', 'x(t)=(-4.9*t^2+10)'],
    ],
    note: 'sistemas simbólicos ainda não',
  },
  ...CONSTANTS,
];
