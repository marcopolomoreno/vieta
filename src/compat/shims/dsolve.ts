/**
 * `dsolve` simbólico no formato do Maple: devolve `x(t) = ...` (para `rhs` funcionar) e aceita
 * condições iniciais `x(0)=a`, `D(x)(0)=b`, `(D@@2)(x)(0)=c`, que o Giac 1.9 não entende.
 * O auxiliar resolve a solução geral, impõe as condições e acha as constantes. Equações e
 * condições podem vir de variáveis: o que não é condição escrita na chamada é separado pelo
 * `calc_dsode` e pelo `calc_dsics` durante o cálculo.
 * Sistemas (`{x(t), y(t)}`) lineares de 1ª ordem com coeficientes constantes passam pela forma
 * matricial Y' = A*Y + b, a única que o Giac resolve. `numeric` fica em `plots.ts`.
 */
import { detokenize, listItems, matchGroup, tokenize } from '../tokens';
import { HELPER_PREFIX, type Shim } from './types';

const P = HELPER_PREFIX;
const NAME = '[A-Za-z_][A-Za-z0-9_]*';

/** `(a)` → `a`; null se não for um par de parênteses só, com um argumento. */
function point(code: string): string | null {
  const tokens = tokenize(code.trim());
  const group = tokens[0]?.text === '(' ? matchGroup(tokens, 0) : null;
  return group && group.close === tokens.length - 1 && group.args.length === 1 ? detokenize(tokens.slice(1, -1)) : null;
}

/** Condição inicial: [ordem da derivada, ponto, valor], ou null se for uma equação. */
function initialCondition(item: string, f: string): [number, string, string] | null {
  const eq = splitEquation(item);
  if (!eq) return null;
  const [lhs, rhs] = eq;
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
    if (at === null) continue;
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

/** `numeric`, `type=numeric`; `output=listprocedure`, `events=[…]`. O resto (method=…) é ignorado. */
function numericOptions(opts: string[]): { numeric: boolean; listproc: boolean; events: string | undefined } {
  const flat = opts.map((o) => o.replace(/\s+/g, ''));
  return {
    numeric: flat.some((o) => o === 'numeric' || o === 'type=numeric'),
    listproc: flat.some((o) => o === 'output=listprocedure'),
    events: opts.map((o) => splitEquation(o)).find((eq) => eq?.[0].trim() === 'events')?.[1].trim(),
  };
}

/** `[…]` ou `{…}` separado nos itens, ou null. */
function items(code: string): string[] | null {
  const s = code.trim();
  return /^(\[.*\]|\{.*\})$/s.test(s) ? listItems(s) : null;
}

/**
 * `events=[[x(t)=0, halt], [t=1, x(t)=x(t)+1]]` → `[[g, 0], [g, [[alvo, valor]]]]`, em que o
 * evento acontece quando g troca de sinal. Condições, procedimentos e as outras ações do Maple
 * não são aceitos (null).
 */
function eventList(code: string): string | null {
  const events = items(code)?.map((event) => {
    const parts = items(event);
    if (!parts || parts.length !== 2 || items(parts[0])) return null;
    const [trigger, action] = parts.map((p) => p.trim());
    const eq = splitEquation(trigger);
    const g = eq ? `(${eq[0].trim()})-(${eq[1].trim()})` : trigger;
    if (action === 'halt') return `[${g},0]`;
    const changes = (items(action) ?? [action]).map((change) => {
      const c = splitEquation(change);
      return c ? `[${c[0].trim()},${c[1].trim()}]` : null;
    });
    return changes.length > 0 && changes.every(Boolean) ? `[${g},[${changes.join(',')}]]` : null;
  });
  return events && events.every(Boolean) ? `[${events.join(',')}]` : null;
}

interface System {
  eqs: string[];
  fs: string[];
  /** Variável independente. */
  t: string;
  /** Condições iniciais, cada uma `[j, ordem, ponto, valor]` da função `fs[j-1]`. */
  ics: string[];
}

/** `dsolve({equações, condições}, {x(t), y(t)})` separado em partes, ou null. */
function parseSystem(args: string[]): System | null {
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
  for (const item of systemItems(args[0])) {
    const j = fs.findIndex((f) => initialCondition(item, f));
    if (j >= 0) {
      const [order, at, value] = initialCondition(item, fs[j])!;
      ics.push(`[${j + 1},${order},${at},${value}]`);
    } else eqs.push(item);
  }
  return { eqs, fs, t, ics };
}

/** `a union b` separado nas parcelas do nível de cima. */
function unionParts(code: string): string[] {
  const tokens = tokenize(code);
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  tokens.forEach((token, i) => {
    if (token.kind === 'op' && '([{'.includes(token.text)) depth++;
    else if (token.kind === 'op' && ')]}'.includes(token.text)) depth--;
    else if (depth === 0 && token.kind === 'name' && token.text === 'union') {
      parts.push(detokenize(tokens.slice(start, i)));
      start = i + 1;
    }
  });
  return [...parts, detokenize(tokens.slice(start))];
}

/** As equações e condições escritas no sistema, abrindo conjuntos, listas e uniões. */
function systemItems(code: string): string[] {
  const parts = unionParts(code);
  if (parts.length > 1) return parts.flatMap(systemItems);
  return items(code)?.flatMap(systemItems) ?? [code.trim()];
}

/**
 * Condição inicial escrita na própria chamada → `["x", ordem, ponto, valor]`. Reconhecida no
 * texto, não depende da forma em que o Giac a guarda (o giacjs 1.9 calcula `x(0)` como 0).
 */
function literalCondition(item: string): string | null {
  const m = new RegExp(`^(?:\\(\\s*D\\s*@@\\s*\\d+\\s*\\)\\s*\\(\\s*|(?:D\\s*\\(\\s*)+)?(${NAME})`).exec(item);
  if (!m || m[1] === 'D' || /\bdiff\s*\(/.test(item)) return null;
  const ic = initialCondition(item, m[1]);
  return ic && `["${m[1]}",${ic.join(',')}]`;
}

/**
 * dsolve(sistema, numeric): sistema de 1ª ordem resolvido pelo odesolve do Giac. A lista das
 * funções é opcional, e o sistema pode vir de variáveis: quem separa equações de condições e
 * acha as funções é o `calc_dsauto` (`plots.ts`).
 */
function dsolveNumeric(args: string[], listproc: boolean, events: string | undefined): string {
  const unknowns = args.slice(1).find((a) => a.trim() !== 'numeric' && !splitEquation(a)) ?? '';
  const eqs: string[] = [];
  const ics: string[] = [];
  for (const item of systemItems(args[0])) {
    const ic = literalCondition(item);
    if (ic) ics.push(ic);
    else eqs.push(item);
  }
  const list = events === undefined ? '[]' : eventList(events);
  if (list === null) return `${P}dsnoevent()`;
  return `${P}dsauto([${eqs.join(',')}],[${unknowns}],[${ics.join(',')}],${listproc ? 1 : 0},${list})`;
}

/**
 * Itens, funções e variável para o `calc_dsode` e o `calc_dsics`. As funções vão como texto:
 * nos argumentos, o `dsolve` do Giac troca o nome `y` por `y(t)`.
 */
function writtenSystem(items: string[], fs: string[], t: string): string {
  return `[${items.join(',')}],[${fs.map((f) => `"${f}"`).join(',')}],${t}`;
}

/** Sistema simbólico; a resposta sai em conjunto ou lista, como vieram as funções. */
function dsolveSystem(args: string[]): string | null {
  const open = args[1].trim()[0];
  const sys = parseSystem(args);
  if (!sys || (open !== '{' && open !== '[')) return null;
  const { eqs, fs, t, ics } = sys;
  // uma função só: vale o caminho de uma equação, que também resolve ordens maiores
  if (fs.length === 1) {
    const single = dsolve([args[0], `${fs[0]}(${t})`]);
    if (single !== null) return open === '{' ? `{${single}}` : `[${single}]`;
  }
  const written = writtenSystem(eqs, fs, t);
  const list = `${P}dsode(${written}),[${fs.join(',')}],${t}`;
  const y = `${P}Y(${t})`;
  // como no caso de uma equação, o desolve é chamado fora dos auxiliares
  const general = `desolve(diff(${y},${t})=${P}dsmat(${list},1)*${y}+${P}dsmat(${list},2),${y})`;
  return `${P}dsys(${general},${list},${P}dsics(${written},[${ics.join(',')}]),${open === '{' ? 1 : 0})`;
}

function dsolve(args: string[]): string | null {
  const o = numericOptions(args.slice(1));
  if (o.numeric) return dsolveNumeric(args, o.listproc, o.events);
  if (args.length !== 2) return null; // method=…: deixa com o Giac
  const unknown = new RegExp(`^\\s*(${NAME})\\s*\\(\\s*(${NAME})\\s*\\)\\s*$`).exec(args[1]);
  if (!unknown) return dsolveSystem(args);
  const [, f, t] = unknown;
  const eqs: string[] = [];
  const ics: string[] = [];
  for (const item of systemItems(args[0])) {
    const ic = initialCondition(item, f);
    if (ic) ics.push(`[1,${ic.join(',')}]`);
    else eqs.push(item);
  }
  if (eqs.length === 0) return null;
  const written = writtenSystem(eqs, [f], t);
  const ode = `${P}dsode1(${written})`;
  // o dsolve do Giac recusa variáveis que são parâmetros de proc: chamado fora do auxiliar
  return `${f}(${t})=${P}dsolve(dsolve(${ode},${f}(${t})),${ode},${t},${P}dsics(${written},[${ics.join(',')}]))`;
}

/*
 * Sistemas. `calc_dsmat` põe as equações na forma Y' = A*Y + b e devolve A (parte 1) ou b
 * (parte 2); `calc_dsys` recebe a solução geral do Giac, impõe as condições iniciais e monta
 * `{x(t) = ..., y(t) = ...}`. O `calc_dsmat` roda dentro dos argumentos do `desolve`, que
 * engoliria o erro dele: o motivo fica em `calc_dserr`, o sistema vira zero e quem reclama é o
 * `calc_dsys`. Todos os locais têm prefixo: o Giac tem escopo dinâmico e um local `b`
 * esconderia o `b` das equações.
 */
const V = `${P}v`;
const SYSTEM_DEFINE = `${P}dsflat := proc(${V}items) local ${V}r, ${V}a;
      ${V}r := [];
      for ${V}a in ${V}items do
        if type(${V}a) = DOM_LIST then ${V}r := [op(${V}r), op(${P}dsflat(${V}a))] else ${V}r := append(${V}r, ${V}a) fi
      od;
      ${V}r end proc;
    ${P}dscond := proc(${V}e, ${V}names, ${V}t) local ${V}a, ${V}p, ${V}g, ${V}h, ${V}k, ${V}m, ${V}j;
      if string(sommet(${V}e)) <> string(sommet(1=2)) then return [] fi;
      ${V}a := lhs(${V}e);
      if string(sommet(${V}a)) <> "'of'" then return [] fi;
      ${V}p := [op(${V}a)]; ${V}g := ${V}p[1]; ${V}m := 0;
      # D(f) fica como function_diff(f); D(D(f)) e (D@@k)(f), como (function_diff@@k)(f)
      if string(sommet(${V}g)) = "'function_diff'" then
        ${V}g := op(${V}g); ${V}m := 1
      else
        if string(sommet(${V}g)) = "'of'" then
          ${V}h := [op(${V}g)];
          if string(sommet(${V}h[1])) = "'@@'" then
            ${V}k := [op(${V}h[1])];
            if string(${V}k[1]) = "'function_diff'" then ${V}m := ${V}k[2]; ${V}g := ${V}h[2] fi
          fi
        fi
      fi;
      ${V}j := contains(${V}names, string(${V}g));
      if ${V}j = 0 then return [] fi;
      if has(${V}p[2], ${V}t) then return [] fi;
      [${V}j, ${V}m, ${V}p[2], rhs(${V}e)] end proc;
    ${P}dsnames := proc(${V}fs) local ${V}r, ${V}a;
      ${V}r := [];
      for ${V}a in ${V}fs do
        if type(${V}a) = DOM_STRING then ${V}r := append(${V}r, ${V}a) else ${V}r := append(${V}r, string(${V}a)) fi
      od;
      ${V}r end proc;
    ${P}dsode := proc(${V}items, ${V}fs, ${V}t) local ${V}r, ${V}e, ${V}names;
      ${V}names := ${P}dsnames(${V}fs);
      ${V}r := [];
      for ${V}e in ${P}dsflat(${V}items) do
        if size(${P}dscond(${V}e, ${V}names, ${V}t)) = 0 then ${V}r := append(${V}r, ${V}e) fi
      od;
      ${V}r end proc;
    ${P}dsode1 := proc(${V}items, ${V}fs, ${V}t) local ${V}r;
      ${V}r := ${P}dsode(${V}items, ${V}fs, ${V}t);
      if size(${V}r) = 1 then return ${V}r[1] fi;
      ${V}r end proc;
    ${P}dsics := proc(${V}items, ${V}fs, ${V}t, ${V}written) local ${V}r, ${V}e, ${V}c, ${V}names;
      ${V}names := ${P}dsnames(${V}fs);
      ${V}r := ${V}written;
      for ${V}e in ${P}dsflat(${V}items) do
        ${V}c := ${P}dscond(${V}e, ${V}names, ${V}t);
        if size(${V}c) > 0 then ${V}r := append(${V}r, ${V}c) fi
      od;
      ${V}r end proc;
    ${P}dserr := "";
    ${P}dsmat := proc(${V}eqs, ${V}fs, ${V}t, ${V}part) global ${P}dserr;
      local ${V}n, ${V}r, ${V}i, ${V}j, ${V}row, ${V}z;
      ${V}n := size(${V}fs);
      ${V}r := ${P}dslin(${V}eqs, ${V}fs, ${V}t);
      if type(${V}r) <> DOM_STRING then return ${V}r[${V}part] fi;
      ${P}dserr := ${V}r;
      ${V}z := [];
      for ${V}i from 1 to ${V}n do ${V}z := [op(${V}z), 0] od;
      if ${V}part = 2 then return ${V}z fi;
      ${V}row := [];
      for ${V}i from 1 to ${V}n do ${V}row := [op(${V}row), ${V}z] od;
      ${V}row end proc;
    ${P}dslin := proc(${V}eqs, ${V}fs, ${V}t)
      local ${V}E, ${V}n, ${V}i, ${V}j, ${V}k, ${V}e, ${V}f, ${V}d, ${V}y, ${V}row, ${V}M, ${V}K, ${V}c, ${V}zero, ${V}all;
      ${V}E := ${P}dsflat(${V}eqs);
      ${V}n := size(${V}fs);
      if size(${V}E) <> ${V}n then return "the numbers of equations and of unknown functions differ" fi;
      ${V}d := []; ${V}y := []; ${V}zero := [];
      for ${V}j from 1 to ${V}n do
        ${V}d := [op(${V}d), expr(cat("${P}vd", ${V}j))];
        ${V}y := [op(${V}y), expr(cat("${P}vy", ${V}j))];
        ${V}zero := [op(${V}zero), ${V}d[${V}j] = 0, ${V}y[${V}j] = 0]
      od;
      ${V}all := [op(${V}d), op(${V}y)];
      ${V}M := []; ${V}K := []; ${V}c := [];
      for ${V}i from 1 to ${V}n do
        ${V}e := ${V}E[${V}i];
        if string(sommet(${V}e)) = string(sommet(1=2)) then ${V}e := lhs(${V}e) - rhs(${V}e) fi;
        for ${V}f in ${V}fs do
          for ${V}k from 2 to 6 do
            if string(subs(diff(${V}f(${V}t), ${V}t, ${V}k) = ${P}mark, ${V}e)) <> string(${V}e) then
              return "only first order systems are supported" fi
          od
        od;
        for ${V}j from 1 to ${V}n do
          ${V}f := ${V}fs[${V}j];
          ${V}e := subs(diff(${V}f(${V}t), ${V}t) = ${V}d[${V}j], ${V}e)
        od;
        for ${V}j from 1 to ${V}n do
          ${V}f := ${V}fs[${V}j];
          ${V}e := subs(${V}f(${V}t) = ${V}y[${V}j], ${V}e)
        od;
        for ${V}f in ${V}fs do
          if has(${V}e, ${V}f) then return "the unknown functions must appear only as f(t) and diff(f(t), t)" fi
        od;
        ${V}row := [];
        for ${V}j from 1 to ${V}n do ${V}row := [op(${V}row), diff(${V}e, ${V}d[${V}j])] od;
        ${V}M := [op(${V}M), ${V}row];
        ${V}row := [];
        for ${V}j from 1 to ${V}n do ${V}row := [op(${V}row), diff(${V}e, ${V}y[${V}j])] od;
        ${V}K := [op(${V}K), ${V}row];
        ${V}c := [op(${V}c), subs(${V}zero, ${V}e)]
      od;
      for ${V}f in ${V}all do
        if has([${V}M, ${V}K], ${V}f) then return "only linear systems are supported" fi
      od;
      if has([${V}M, ${V}K], ${V}t) then return "only systems with constant coefficients are supported" fi;
      if string(normal(det(${V}M))) = "0" then return "unable to isolate the derivatives" fi;
      ${V}M := inverse(${V}M);
      [map(${V}row -> map(normal, ${V}row), -(${V}M*${V}K)), map(normal, -(${V}M*${V}c))] end proc;
    ${P}dsys := proc(${V}sol, ${V}eqs, ${V}fs, ${V}t, ${V}ics, ${V}asset) global ${P}dserr;
      local ${V}n, ${V}g, ${V}s, ${V}k, ${V}j, ${V}a, ${V}b, ${V}e, ${V}f, ${V}conds, ${V}cs, ${V}names, ${V}r, ${V}float;
      ${V}n := size(${V}fs);
      if ${P}dserr <> "" then ${V}s := cat("(in dsolve) ", ${P}dserr); ${P}dserr := ""; error ${V}s fi;
      if size(${V}sol) = 0 then error "(in dsolve) unable to solve this system" fi;
      ${V}g := ${V}sol[1];
      ${V}s := string(${V}g);
      if type(${V}g) <> DOM_LIST or size(${V}g) <> ${V}n or contains(${V}s, "ilaplace") > 0 or contains(${V}s, "rootof") > 0 or contains(${V}s, "undef") > 0 then
        error "(in dsolve) unable to solve this system" fi;
      ${V}b := ${P}dslin(${V}eqs, ${V}fs, ${V}t)[2];
      # o Giac escreve as raízes sqrt(delta^2) como abs(delta), e a solução é par nelas. Fica como
      # veio se as equações já têm abs ou se há termos em t (a integral deles pode gerar ln(abs(t)))
      if contains(string(${P}dsflat(${V}eqs)), "abs(") = 0 and not has(${V}b, ${V}t) then
        ${V}g := expr(replace(${V}s, "abs(", "(")) fi;
      if size(${V}ics) > 0 then
        # coeficientes e termos constantes e um só ponto inicial: resolve em t - a, e as
        # condições caem em t = 0 (senão sobram frações de cos(a)^2 + sin(a)^2)
        ${V}a := ${V}ics[1][3];
        for ${V}k from 2 to size(${V}ics) do
          if string(${V}ics[${V}k][3]) <> string(${V}a) then ${V}a := 0 fi
        od;
        if string(${V}a) <> "0" and not has(${V}b, ${V}t) then
          ${V}g := subs(${V}t = ${V}t - ${V}a, ${V}g) fi;
        ${V}conds := [];
        for ${V}k from 1 to size(${V}ics) do
          ${V}j := ${V}ics[${V}k][1];
          ${V}e := ${V}g[${V}j];
          if ${V}ics[${V}k][2] > 0 then ${V}e := diff(${V}e, ${V}t, ${V}ics[${V}k][2]) fi;
          ${V}conds := [op(${V}conds), subs(${V}t = ${V}ics[${V}k][3], ${V}e) = ${V}ics[${V}k][4]]
        od;
        ${V}names := lname(${V}conds);
        ${V}cs := [];
        for ${V}k from 0 to ${V}n - 1 do
          ${V}e := expr(cat("c_", ${V}k));
          if has(${V}names, ${V}e) then ${V}cs := [op(${V}cs), ${V}e] fi
        od;
        ${V}s := solve(${V}conds, ${V}cs);
        if size(${V}s) = 0 then error "(in dsolve) the initial conditions cannot be satisfied" fi;
        if type(${V}s[1]) = DOM_LIST then ${V}s := ${V}s[1] fi;
        ${V}g := subs(${V}s, ${V}g)
      fi;
      ${V}float := string(exact([${P}dsflat(${V}eqs), ${V}ics])) <> string([${P}dsflat(${V}eqs), ${V}ics]);
      ${V}r := [];
      for ${V}j from 1 to ${V}n do
        # ratnormal cancela os fatores sem trocar exp(3*t) por exp(t)^3, como faria o normal
        ${V}e := ratnormal(${V}g[${V}j]);
        if ${V}float then ${V}e := evalf(${V}e) fi;
        ${V}f := ${V}fs[${V}j];
        ${V}r := [op(${V}r), ${V}f(${V}t) = ${V}e]
      od;
      if ${V}asset = 1 then return {op(${V}r)} fi;
      ${V}r end proc`;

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
      if type(eq) = DOM_LIST then error "(in dsolve) expected one differential equation for one unknown function" fi;
      g := g0;
      if type(g)==DOM_LIST and size(g) = 0 then error "unable to solve the ODE" fi;
      if size(ics) > 0 then
        conds := [];
        for k from 1 to nops(ics) do
          if ics[k][2] == 0 then e := g else e := diff(g, t, ics[k][2]) fi;
          conds := [op(conds), subs(t = ics[k][3], e) = ics[k][4]];
        od;
        cs := [op({op(lname(g))} minus {op(lname(eq)), t})];
        s := solve(conds, cs);
        if size(s) = 0 then error "the initial conditions cannot be satisfied" fi;
        if type(s[1], vector) then s := s[1] fi;
        g := subs(s, g);
        # com floats, normal junta os coeficientes (simplify deixa 49.0*t^2*0.1)
        if string(exact(g)) <> string(g) then g := normal(g) else g := simplify(g) fi;
      fi;
      g end proc;
    ${P}dsnoevent := proc() error "(in dsolve/numeric) this kind of event is not supported" end proc;
    ${SYSTEM_DEFINE}`,
    examples: [
      ['dsolve(diff(y(x),x)=y(x), y(x));', 'y(x)=(_C1*exp(x))'],
      ['dsolve({diff(x(t),t,t)+x(t)=0, x(0)=0, D(x)(0)=1}, x(t));', 'x(t)=(sin(t))'],
      ['dsolve({diff(x(t),t,t)=-x(t), x(0)=1, (D@@1)(x)(0)=0}, x(t));', 'x(t)=(cos(t))'],
      ['s := dsolve({diff(x(t),t)=-2*x(t), x(0)=3}, x(t)): rhs(s);', '3*exp(-2*t)'],
      ['dsolve({diff(x(t),t$2)=-9.8, x(0)=10, D(x)(0)=0}, x(t));', 'x(t)=(-4.9*t^2+10)'],
      // equações e condições guardadas em variáveis, sozinhas ou unidas
      ['eq := diff(x(t),t)=-x(t): ic := x(0)=2: dsolve({eq, ic}, x(t));', 'x(t)=(2*exp(-t))'],
      ['s := {diff(y(t),t,t)=-y(t), y(0)=0, D(y)(0)=1}: dsolve(s, y(t));', 'y(t)=(sin(t))'],
      ['ic := y(0)=1, D(y)(0)=0, (D@@2)(y)(0)=2: dsolve({diff(y(t),t,t,t)=0, ic}, y(t));', 'y(t)=(t^2+1)'],
      ['k := 3: ic := y(0)=k: dsolve({diff(y(t),t)=-k*y(t)} union {ic}, y(t));', 'y(t)=(3*exp(-3*t))'],
      ['sys := {diff(x(t),t)=y(t), diff(y(t),t)=-x(t)}: ics := {x(0)=1, y(0)=0}: dsolve(sys union ics, [x(t), y(t)]);', '[x(t)=(cos(t)),y(t)=(-sin(t))]'],
      ['dsolve({diff(y(t),t)=y(t), diff(y(t),t)=2*y(t)}, y(t));', 'ERRO: Error, (in dsolve) expected one differential equation for one unknown function'],
      // sistemas: equações de Bloch com relaxação, equações guardadas em variáveis
      [
        'q1 := diff(u(t),t)=delta*v(t)-u(t)/T12: q2 := diff(v(t),t)=-delta*u(t)-v(t)/T12: q3 := diff(w(t),t)=-(w(t)-1)/T22: dsolve({q1, q2, q3, u(0)=u0, v(0)=v0, w(0)=w0}, {u(t), v(t), w(t)});',
        '{u(t)=(u0*exp(-t/T12)*cos(delta*t)+v0*exp(-t/T12)*sin(delta*t)),v(t)=(-u0*exp(-t/T12)*sin(delta*t)+v0*exp(-t/T12)*cos(delta*t)),w(t)=(-exp(-t/T22)+w0*exp(-t/T22)+1)}',
      ],
      ['dsolve({diff(x(t),t)=y(t), diff(y(t),t)=-x(t)}, {x(t), y(t)});', '{x(t)=(_C1*cos(t)+_C2*sin(t)),y(t)=(-_C1*sin(t)+_C2*cos(t))}'],
      ['sys := {diff(x(t),t)=y(t), diff(y(t),t)=-x(t)}: dsolve({sys, x(0)=1, y(0)=0}, [x(t), y(t)]);', '[x(t)=(cos(t)),y(t)=(-sin(t))]'],
      ['dsolve({diff(x(t),t)=y(t), diff(y(t),t)=-x(t), x(1)=0, y(1)=1}, {x(t), y(t)});', '{x(t)=(sin(t-1)),y(t)=(cos(t-1))}'],
      ['dsolve({diff(x(t),t)=-abs(k)*y(t), diff(y(t),t)=abs(k)*x(t), x(0)=1, y(0)=0}, {x(t), y(t)});', '{x(t)=(cos(t*abs(k))),y(t)=(sin(t*abs(k)))}'],
      ['s := dsolve({diff(x(t),t)=-x(t), diff(y(t),t)=-2*y(t), x(0)=3, y(0)=4}, {x(t), y(t)}): subs(s, x(t) + y(t));', '3*exp(-t)+4*exp(-2*t)'],
      ['dsolve({diff(x(t),t)=-x(t), x(0)=2}, {x(t)});', '{x(t)=(2*exp(-t))}'],
      ['dsolve({diff(x(t),t)=x(t)*y(t), diff(y(t),t)=-x(t)}, {x(t), y(t)});', 'ERRO: Error, (in dsolve) only linear systems are supported'],
      ['dsolve({diff(x(t),t)=t*y(t), diff(y(t),t)=-x(t)}, {x(t), y(t)});', 'ERRO: Error, (in dsolve) only systems with constant coefficients are supported'],
      ['dsolve({diff(x(t),t,t)=y(t), diff(y(t),t)=-x(t)}, {x(t), y(t)});', 'ERRO: Error, (in dsolve) only first order systems are supported'],
      // o motivo de um erro não sobra para o sistema seguinte
      ['dsolve({diff(x(t),t)=y(t)}, {x(t), y(t)}); dsolve({diff(x(t),t)=x(t), diff(y(t),t)=y(t)}, {x(t), y(t)});', 'ERRO: Error, (in dsolve) the numbers of equations and of unknown functions differ'],
      ['dsolve({diff(x(t),t)=x(t), diff(y(t),t)=y(t)}, {x(t), y(t)});', '{x(t)=(_C1*exp(t)),y(t)=(_C2*exp(t))}'],
    ],
    note: 'sistemas: só lineares de 1ª ordem com coeficientes constantes',
  },
  ...CONSTANTS,
];
