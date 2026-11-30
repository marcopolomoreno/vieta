/**
 * Gráficos. Cada comando (`plot`, `display`, `odeplot`…) vira `calc_plot("tipo", [args])`: o
 * Giac avalia os argumentos (variáveis, `Pi`, listas montadas em laço), emite-os em forma
 * linear e devolve o marcador `calc_PLOT(n)`. O motor recolhe o que foi emitido, amostra e
 * guarda o gráfico n (`plot/build.ts`); um resultado `calc_PLOT(n)` é exibido como gráfico.
 * Como o marcador é um valor comum, `p := plot(...)`, `display([p1, p2])` e gráficos montados
 * em laços ou procedimentos funcionam.
 *
 * `dsolve(..., numeric)` também mora aqui: o auxiliar reduz o sistema à primeira ordem e
 * devolve um procedimento `sol(t)` que integra com o `odesolve` nativo do Giac (RK45).
 */
import { HELPER_PREFIX, type Shim } from './types';

const P = HELPER_PREFIX;

/** Comandos de gráfico que este módulo entende, com o pacote do Maple onde moram. */
const COMMANDS: [string, string | undefined][] = [
  ['plot', undefined], ['plot3d', undefined],
  ['display', 'plots'], ['display3d', 'plots'], ['animate', 'plots'], ['animate3d', 'plots'],
  ['pointplot', 'plots'], ['pointplot3d', 'plots'], ['listplot', 'plots'], ['polarplot', 'plots'],
  ['implicitplot', 'plots'], ['odeplot', 'plots'], ['fieldplot', 'plots'], ['gradplot', 'plots'],
  ['textplot', 'plots'], ['polygonplot', 'plots'], ['logplot', 'plots'], ['semilogplot', 'plots'],
  ['loglogplot', 'plots'], ['spacecurve', 'plots'], ['contourplot', 'plots'], ['densityplot', 'plots'],
  ['complexplot', 'plots'], ['arrow', 'plots'], ['contourplot3d', 'plots'], ['tubeplot', 'plots'],
  ['implicitplot3d', 'plots'],
  ['DEplot', 'DEtools'], ['phaseportrait', 'DEtools'], ['dfieldplot', 'DEtools'],
];

export const PLOT_KINDS = new Set(COMMANDS.map(([c]) => c));

const DEFINE = `${P}np := 0;
  ${P}plot := proc(kind, L) global ${P}np; local R, i;
    ${P}np := ${P}np + 1;
    R := ["plot", ${P}np, kind];
    for i from 1 to size(L) do R := [op(R), ${P}desum(L[i], 0)] od;
    ${P}emit(R);
    ${P}PLOT(${P}np) end proc;
  ${P}samp := proc(e, v, L) local r, k;
    r := []; for k from 1 to size(L) do r := [op(r), evalf(subs(v = L[k], e))] od; r end proc;
  ${P}samp2 := proc(e, u, v, L) local r, k;
    r := []; for k from 1 to size(L) do r := [op(r), evalf(subs([u = L[k][1], v = L[k][2]], e))] od; r end proc;
  ${P}sampq := proc(s, v, L) local r, k, f;
    f := expr(cat("(", v, ")->", s));
    r := []; for k from 1 to size(L) do r := [op(r), evalf(f(L[k]))] od; r end proc;
  ${P}sampf := proc(f, L) local r, k;
    r := []; for k from 1 to size(L) do r := [op(r), evalf(f(L[k]))] od; r end proc;
  ${P}sampf2 := proc(f, L) local r, k;
    r := []; for k from 1 to size(L) do r := [op(r), evalf(f(L[k][1], L[k][2]))] od; r end proc;
  ${P}sampf3 := proc(f, L) local r, k;
    r := []; for k from 1 to size(L) do r := [op(r), evalf(f(L[k][1], L[k][2], L[k][3]))] od; r end proc`;

/**
 * dsolve numérico. `calc_dsauto` recebe o sistema como veio (itens, que podem ser conjuntos
 * guardados em variáveis; a lista das funções, que pode faltar; e as condições escritas na
 * chamada, marcadas pelo shim), separa equações de condições e chama o `calc_dsnum`.
 * No `calc_dsnum`, eqs: equações (sem condições iniciais); fs: funções [x, y]; ics: listas
 * [j, ordem, ponto, valor] da função fs[j]. listproc: 0 = procedimento sol(t); 1 = lista de
 * procedimentos (output=listprocedure); 2 = só o número do sistema, com condições que faltam
 * valendo 0 (DEplot, que pode desenhar o campo sem curvas). Para cada função, troca diff(f(t),t,k) por
 * calc_f_k, isola as derivadas mais altas e guarda o sistema de 1ª ordem em calc_odes.
 * events: listas [g, ação] — o evento acontece quando g(t) troca de sinal; a ação é 0 (halt) ou
 * uma lista [alvo, valor] que muda o estado (ver `shims/dsolve.ts`).
 */
const ODE_DEFINE = `${P}odes := [];
  ${P}odemem := [];
  ${P}dsflat := proc(items) local r, a;
    r := [];
    for a in items do
      if type(a) = DOM_LIST then r := [op(r), op(${P}dsflat(a))] else r := append(r, a) fi
    od;
    r end proc;
  ${P}dsfind := proc(e, acc) local r, k, a, g;
    r := acc;
    if type(e) = DOM_LIST then for a in e do r := ${P}dsfind(a, r) od; return r fi;
    k := string(sommet(e));
    if k = "'id'" then return r fi;
    if k = "'diff'" then
      g := [op(e)][1];
      while string(sommet(g)) = "'diff'" do g := [op(g)][1] od;
      if string(sommet(g)) = "'of'" then r := append(r, [op(g)]) fi;
      return r
    fi;
    for a in [op(e)] do r := ${P}dsfind(a, r) od;
    r end proc;
  ${P}dsauto := proc(items, vars, marks, listproc, events) local E, pairs, names, fs, eqs, ics, e, p, a, g, j, m, t;
    E := ${P}dsflat(items);
    if size(vars) > 0 then
      pairs := [];
      for a in ${P}dsflat(vars) do
        if string(sommet(a)) <> "'of'" then error "(in dsolve/numeric) the unknowns must be functions, like y(t)" fi;
        pairs := append(pairs, [op(a)])
      od
    else
      pairs := ${P}dsfind(E, [])
    fi;
    if size(pairs) = 0 then error "(in dsolve/numeric) no derivative of an unknown function was found" fi;
    t := pairs[1][2];
    names := [];
    for p in pairs do
      if type(p[2]) <> DOM_IDENT or string(p[2]) <> string(t) then
        error "(in dsolve/numeric) the unknown functions must depend on one and the same variable" fi;
      if contains(names, string(p[1])) = 0 then names := append(names, string(p[1])) fi
    od;
    # sem a lista, a ordem é a alfabética
    if size(vars) = 0 then names := sort(names) fi;
    fs := [];
    for a in names do
      j := 0;
      for p in pairs do if j = 0 and string(p[1]) = a then fs := append(fs, p[1]); j := 1 fi od
    od;
    eqs := []; ics := [];
    for e in E do
      if size(${P}dsfind(e, [])) > 0 then eqs := append(eqs, e)
      else
        # condição inicial guardada numa variável: f(a) = v ou D(f)(a) = v
        j := 0;
        if string(sommet(e)) = string(sommet(1=2)) then
          a := lhs(e);
          if string(sommet(a)) = "'of'" then
            p := [op(a)]; g := p[1]; m := 0;
            if string(sommet(g)) = "'function_diff'" then g := op(g); m := 1 fi;
            j := contains(names, string(g));
            if j > 0 then if has(p[2], t) then j := 0 fi fi
          fi
        fi;
        if j = 0 then error "(in dsolve/numeric) invalid equation or initial condition: " + string(e) fi;
        ics := append(ics, [j, m, p[2], rhs(e)])
      fi
    od;
    for a in marks do
      j := contains(names, a[1]);
      if j = 0 or has(a[3], t) then error "(in dsolve/numeric) invalid initial condition for " + a[1] fi;
      ics := append(ics, [j, a[2], a[3], a[4]])
    od;
    ${P}dsnum(eqs, fs, t, ics, listproc, events) end proc;
  ${P}dsnum := proc(eqs, fs, t, ics, listproc, events) global ${P}odes, ${P}odemem; local E, j, k, f, m, ord, S, q, H, sol, Y, F, Y0, t0, p, c, v, n, R, ev, acts, e, g;
    E := eqs; ord := []; S := []; ev := events;
    for j from 1 to size(fs) do
      f := fs[j]; m := 0;
      for k from 9 downto 1 do
        if m = 0 and string(subs(diff(f(t), t, k) = ${P}mark, E)) <> string(E) then m := k fi
      od;
      if m = 0 then error "no derivative of the unknown function found" fi;
      ord := [op(ord), m];
      q := [];
      for k from 0 to m do q := [op(q), expr(cat("${P}", string(f), "_", k))] od;
      S := [op(S), q];
      for k from m downto 1 do E := subs(diff(f(t), t, k) = q[k+1], E) od;
      E := subs(f(t) = q[1], E);
      if size(ev) > 0 then
        for k from m downto 1 do ev := subs(diff(f(t), t, k) = q[k+1], ev) od;
        ev := subs(f(t) = q[1], ev)
      fi;
    od;
    H := [];
    for j from 1 to size(fs) do H := [op(H), S[j][ord[j]+1]] od;
    sol := solve(E, H);
    if size(sol) = 0 then error "unable to isolate the highest derivatives" fi;
    if type(sol[1]) == DOM_LIST then sol := sol[1] fi;
    Y := []; F := [];
    for j from 1 to size(fs) do
      for k from 0 to ord[j] - 1 do
        Y := [op(Y), S[j][k+1]];
        if k < ord[j] - 1 then F := [op(F), S[j][k+2]] else F := [op(F), subs(sol, S[j][k+2])] fi
      od
    od;
    Y0 := []; t0 := 0; p := 0;
    for j from 1 to size(fs) do
      for k from 0 to ord[j] - 1 do
        v := undef;
        for c in ics do if c[1] = j and c[2] = k then v := evalf(c[4]); t0 := evalf(c[3]) fi od;
        if v = undef then
          if listproc = 2 then v := 0 else error "missing initial condition for " + string(fs[j]) fi
        fi;
        Y0 := [op(Y0), v]
      od
    od;
    # eventos sobre o estado: a derivada mais alta vem da equação, e o alvo vira o seu índice
    if size(ev) > 0 then ev := subs(sol, ev) fi;
    R := [];
    for e in ev do
      g := e[1]; acts := e[2];
      if type(acts) == DOM_LIST then
        c := [];
        for q in acts do
          p := 0;
          for k from 1 to size(Y) do if string(q[1]) = string(Y[k]) then p := k fi od;
          if p = 0 then error "(in dsolve/numeric) an event can only change the unknown functions and their derivatives below the highest order" fi;
          c := append(c, [p, q[2]])
        od;
        acts := c
      fi;
      for j from 1 to size(fs) do
        if has([g, acts], fs[j]) then error "(in dsolve/numeric) this kind of event is not supported" fi
      od;
      R := append(R, [g, acts])
    od;
    ${P}odes := [op(${P}odes), [F, t, Y, t0, Y0, fs, ord, R]];
    ${P}odemem := [op(${P}odemem), [t0, Y0]];
    n := size(${P}odes);
    if listproc = 2 then return n fi;
    if listproc = 0 then return expr(cat("(${P}arg)->${P}odeval(", n, ",${P}arg)")) fi;
    R := [t = expr("(${P}arg)->${P}arg")]; p := 1;
    for j from 1 to size(fs) do
      for k from 0 to ord[j] - 1 do
        p := p + 1;
        if k = 0 then c := fs[j](t) else c := diff(fs[j](t), t, k) fi;
        R := [op(R), c = expr(cat("(${P}arg)->rhs(${P}odeval(", n, ",${P}arg)[", p, "])"))]
      od
    od;
    R end proc;
  ${P}odeval := proc(k, T) local d, t, r, R, j, i, p, f, x;
    d := ${P}odes[k]; t := d[2]; x := evalf(T);
    if type(x) <> DOM_FLOAT and type(x) <> DOM_INT then error "the argument must be numeric, got " + string(T) fi;
    r := ${P}odeat(k, x);
    # um evento halt para a solução antes de x: o instante devolvido é o dele
    x := r[1]; r := r[2];
    R := [t = x]; p := 0;
    for j from 1 to size(d[6]) do
      f := d[6][j];
      R := [op(R), f(t) = r[p+1]];
      for i from 1 to d[7][j] - 1 do R := [op(R), diff(f(t), t, i) = r[p+i+1]] od;
      p := p + d[7][j]
    od;
    R end proc;
  ${P}oderun := proc(d, a, y, b, keep) local t, tc, yc, path, block, span, tol, way, count, q, good;
    t := d[2]; tc := evalf(a); yc := y; path := [[tc, yc]];
    # a folga é menor que o trecho mínimo que o odeevents pede depois de um evento
    span := abs(b - tc); tol := 1e-12 * max(1, abs(b));
    if b >= tc then way := 1 else way := -1 fi;
    good := 1; count := 0;
    while good = 1 and way * (b - tc) > tol do
      block := odesolve(d[1], t = tc .. b, d[3], yc, curve);
      count := count + 1;
      q := block[size(block)];
      if way * (b - q[1]) > tol and (way * (q[1] - tc) <= 1e-7 * span or count >= 1000) then good := 0 fi;
      if keep = 1 then path := [op(path), op(tail(block))] fi;
      tc := q[1]; yc := q[2]
    od;
    [good, tc, yc, path] end proc;
  # sinais dos eventos no instante tc com estado yc
  ${P}odesigns := proc(d, tc, yc) local e, k, S, r;
    S := [d[2] = tc];
    for k from 1 to size(d[3]) do S := append(S, d[3][k] = yc[k]) od;
    r := [];
    for e in d[8] do r := append(r, evalf(subs(S, e[1]))) od;
    r end proc;
  ${P}odeact := proc(d, tc, yc, acts) local k, S, r, q, v;
    S := [d[2] = tc];
    for k from 1 to size(d[3]) do S := append(S, d[3][k] = yc[k]) od;
    r := [];
    for k from 1 to size(yc) do
      v := yc[k];
      # todos os valores novos são calculados com o estado de antes do evento
      for q in acts do if q[1] = k then v := evalf(subs(S, q[2])) fi od;
      r := append(r, v)
    od;
    r end proc;
  # instante em que o evento j troca de sinal entre (lo, ylo) e (hi, yhi), por bisseção
  ${P}odecross := proc(d, j, lo, ylo, hi, yhi) local t, a, ya, z, yz, c, yc, count, side;
    t := d[2]; a := lo; ya := ylo; z := hi; yz := yhi;
    side := sign(${P}odesigns(d, z, yz)[j]);
    count := 0;
    while abs(z - a) > 1e-12 * max(1, abs(z)) and count < 60 do
      c := (a + z) / 2;
      yc := odesolve(d[1], t = a .. c, d[3], ya);
      if sign(${P}odesigns(d, c, yc)[j]) = side then z := c; yz := yc else a := c; ya := yc fi;
      count := count + 1
    od;
    [z, yz] end proc;
  # como o oderun, parando em cada evento. Devolve [ok, t, estado, caminho, evento do halt]
  ${P}odeevents := proc(d, b, keep) local tc, yc, path, span, tol, way, limit, r, block, i, j, g0, g1, off, hit, best, at, last, count, stop, tm, ym, halted, n, q, soon;
    tc := d[4]; yc := d[5]; path := [[tc, yc]];
    tol := 1e-9 * max(1, abs(b)); span := abs(b - tc);
    if b >= tc then way := 1 else way := -1 fi;
    n := size(d[8]);
    g0 := ${P}odesigns(d, tc, yc);
    # off[j] >= 0: o evento j acabou de acontecer e só volta a valer quando se afastar do zero
    off := []; last := [];
    for j from 1 to n do off := append(off, -1); last := append(last, [0, tc]) od;
    count := 0; halted := 0; soon := 0;
    while halted = 0 and way * (b - tc) > tol do
      # trechos curtos: um passo longo demais poderia pular duas trocas de sinal. Logo depois de
      # um evento, um trecho mínimo, para ele voltar a valer antes que possa acontecer de novo
      if soon = 1 then q := 1e-8 * max(1, abs(tc)) else q := span / 100 fi;
      soon := 0;
      if way * (b - tc) > q then limit := tc + way * q else limit := b fi;
      r := ${P}oderun(d, tc, yc, limit, 1);
      block := r[4]; hit := 0; i := 2;
      while hit = 0 and i <= size(block) do
        q := block[i];
        g1 := ${P}odesigns(d, q[1], q[2]);
        best := []; at := [];
        for j from 1 to n do
          if off[j] < 0 and g0[j] <> 0 and g0[j] * g1[j] <= 0 then
            stop := ${P}odecross(d, j, tc, yc, q[1], q[2]);
            if size(best) = 0 then best := stop; at := [j]
            elif way * (best[1] - stop[1]) > 1e-10 * max(1, abs(stop[1])) then best := stop; at := [j]
            elif way * (stop[1] - best[1]) <= 1e-10 * max(1, abs(stop[1])) then at := append(at, j)
            fi
          fi
        od;
        if size(best) = 0 then
          stop := [];
          for j from 1 to n do
            # volta a valer ao mudar de lado ou ao se afastar mais que o resíduo da bisseção
            if off[j] >= 0 and (abs(g1[j]) > off[j] or g0[j] * g1[j] < 0) then stop := append(stop, -1) else stop := append(stop, off[j]) fi
          od;
          off := stop;
          tc := q[1]; yc := q[2]; g0 := g1;
          if keep = 1 then path := append(path, q) fi;
          i := i + 1
        else
          hit := 1
        fi
      od;
      if hit = 1 then
        tm := best[1]; ym := best[2]; count := count + 1;
        if keep = 1 then path := append(path, [tm, ym]) fi;
        for j in at do
          if d[8][j][2] = 0 then halted := j
          else
            # o Giac trata como zero o que está abaixo de 1e-12: pare antes de os saltos chegarem lá
            if (last[j][1] > 0 and abs(tm - last[j][2]) <= 1e-6 * max(1, abs(tm))) or count > 10000 then
              error cat("(in dsolve/numeric) the events accumulate near ", string(tm)) fi;
            ym := ${P}odeact(d, tm, ym, d[8][j][2])
          fi
        od;
        tc := tm; yc := ym; g0 := ${P}odesigns(d, tc, yc);
        q := []; stop := [];
        for j from 1 to n do
          if member(j, at) then
            q := append(q, 2 * abs(g0[j]) + 1e-14); stop := append(stop, [1, tm])
          else q := append(q, off[j]); stop := append(stop, last[j]) fi
        od;
        off := q; last := stop; soon := 1;
        if keep = 1 and halted = 0 then path := append(path, [tc, yc]) fi
      elif r[1] = 0 then
        return [0, tc, yc, path, 0]
      fi
    od;
    [1, tc, yc, path, halted] end proc;
  ${P}odehalt := proc(d, r) local v;
    if r[2] > d[4] then v := "right" else v := "left" fi;
    # o # dentro de uma string vira // no código do Giac em modo Maple
    print(cat("Warning, cannot evaluate the solution further ", v, " of ", string(r[2]), ", event ", char(35), string(r[5]), " triggered a halt")) end proc;
  ${P}odecurve := proc(k, b) local d, r;
    d := ${P}odes[k];
    if size(d[8]) = 0 then
      r := ${P}oderun(d, d[4], d[5], evalf(b), 1);
      return [r[1], r[4]] fi;
    r := ${P}odeevents(d, evalf(b), 1);
    # depois de um halt a curva não vai até b
    if r[5] > 0 then return [0, r[4]] fi;
    [r[1], r[4]] end proc;
  # [instante, estado] da solução em b (o instante é outro só depois de um halt)
  ${P}odeat := proc(k, b) global ${P}odemem; local d, x, q, r, v;
    d := ${P}odes[k]; x := evalf(b);
    if x = d[4] then return [x, d[5]] fi;
    # com eventos integra sempre desde o começo: o ponto guardado não sabe quais já aconteceram
    if size(d[8]) > 0 then
      r := ${P}odeevents(d, x, 0);
      if r[5] > 0 then ${P}odehalt(d, r); return [r[2], r[3]] fi;
      if r[1] = 0 then ${P}odefail(d, x, r[2]) fi;
      return [x, r[3]] fi;
    q := ${P}odemem[k];
    # continua do último ponto calculado quando ele está no caminho até x
    if (q[1] - d[4]) * (x - q[1]) < 0 then q := [d[4], d[5]] fi;
    if x = q[1] then return [x, q[2]] fi;
    r := ${P}oderun(d, q[1], q[2], x, 0);
    if r[1] = 0 then ${P}odefail(d, x, r[2]) fi;
    # o Giac não troca um elemento de uma lista global de dentro de um proc: refaz a lista
    q := [];
    for v from 1 to size(${P}odemem) do
      if v = k then q := append(q, [x, r[3]]) else q := append(q, ${P}odemem[v]) fi
    od;
    ${P}odemem := q;
    [x, r[3]] end proc;
  ${P}odefail := proc(d, x, tc) local v;
    if x > d[4] then v := "right" else v := "left" fi;
    error cat("(in dsolve/numeric) cannot evaluate the solution further ", v, " of ", string(tc), ", probably a singularity") end proc;
  ${P}odesubs := proc(k, e) local d, t, E, j, i, f, p;
    d := ${P}odes[k]; t := d[2]; E := e; p := 0;
    for j from 1 to size(d[6]) do
      f := d[6][j];
      for i from d[7][j] - 1 downto 1 do E := subs(diff(f(t), t, i) = d[3][p+i+1], E) od;
      if d[7][j] > 1 then E := subs((D(f))(t) = d[3][p+2], E) fi;
      E := subs(f(t) = d[3][p+1], E);
      p := p + d[7][j]
    od;
    E end proc`;

/**
 * Troca os nomes locais e parâmetros dos auxiliares por `calc_vnome`. No Giac, um local `x`
 * captura o identificador global `x` guardado num dado (a função x(t) da EDO): `f(t)` com
 * f = x viraria o valor do local.
 */
function prefixLocals(code: string, names: string[]): string {
  const re = new RegExp(`(?<![\\w"])(${names.join('|')})(?![\\w"])`, 'g');
  return code
    .split(/("(?:[^"]|"")*")/)
    .map((part, i) => (i % 2 === 1 ? part : part.replace(re, `${P}v$1`)))
    .join('');
}

/** Locais dos auxiliares de amostragem (o Giac tem escopo dinâmico: `s(t)` do usuário veria um local `s`). */
const SAMPLE_LOCALS = ['kind', 'L', 'R', 'i', 'e', 'v', 'u', 'r', 'k', 'f', 's'];

const ODE_LOCALS = ['items', 'vars', 'marks', 'acc', 'pairs', 'names', 'eqs', 'fs', 't', 'ics', 'listproc', 'E', 'j', 'k', 'f', 'm', 'ord', 'S', 'q', 'H', 'sol', 'Y', 'F', 'Y0', 't0', 'p', 'c', 'v', 'n', 'R', 'T', 'd', 'r', 'i', 'x', 'b', 'e', 'a', 'y', 'keep', 'tc', 'yc', 'path', 'block', 'span', 'tol', 'way', 'count', 'good', 'events', 'ev', 'acts', 'g', 'z', 'ya', 'yz', 'side', 'lo', 'ylo', 'hi', 'yhi', 'limit', 'g0', 'g1', 'off', 'hit', 'best', 'at', 'last', 'stop', 'tm', 'ym', 'halted', 'soon'];

/**
 * Opções cujo valor é uma palavra (`color=red`, `style=point`). No Giac várias dessas palavras
 * são comandos ou constantes (`red` = 1, `navy` = 15, `point` é função): vão como string.
 */
const WORD_OPTIONS = /^\s*(colou?r|style|axes|symbol|linestyle|scaling|coords|shading|arrows|projection|lightmodel|align|legendstyle|adaptive)\s*=/;

function quoteWords(arg: string): string {
  const m = WORD_OPTIONS.exec(arg);
  if (!m) return arg;
  const value = arg.slice(m[0].length).replace(/(?<!["\w])([A-Za-z_]\w*)(?![\w"(])/g, '"$1"');
  return m[0] + value;
}

/**
 * Condições iniciais do DEplot (`[[x(0)=1, y(0)=0]]`) vão sem avaliar, como texto: no Giac
 * `x(0)` vira 0 quando x é a variável padrão.
 */
const DE_COMMANDS = new Set(['DEplot', 'phaseportrait', 'dfieldplot']);
const quoteInits = (a: string, i: number) => (i >= 3 && /^\s*\[/.test(a) ? `"${a.replace(/"/g, '""')}"` : a);

/** `'expr'` (avaliação adiada, como no Maple) vai como texto; o gráfico avalia ponto a ponto. */
function quoteDelayed(a: string): string {
  const m = /^\s*'(.*)'\s*$/s.exec(a);
  return m && !m[1].includes("'") ? `"${m[1].replace(/"/g, '""')}"` : a;
}

const plotCall = (kind: string) => (args: string[]) =>
  `${P}plot("${kind}",[${args.map(quoteWords).map((a, i) => (DE_COMMANDS.has(kind) ? quoteInits(a, i) : quoteDelayed(a))).join(',')}])`;

/** Testes de ouro: o gráfico resumido por `plot/describe.ts`. */
const EXAMPLES: Record<string, [string, string][]> = {
  plot: [
    ['plot(sin(x), x=0..Pi);', 'plot2d[line #FF0000 (0,0)..(3.14,0)]'],
    ['plot([x, 1-x], x=0..1, color=[red, navy]);', 'plot2d[line #FF0000 (0,0)..(1,1); line #232375 (0,1)..(1,0)]'],
    ['plot([cos(t), sin(t), t=0..Pi]);', 'plot2d[line #FF0000 (1,0)..(-1,0)]'],
    ['f := x -> x^2: plot(f, 0..2);', 'plot2d[line #FF0000 (0,0)..(2,4)]'],
    ['g := proc(x) if x < 0 then 0 else x fi end: plot(g, -1..1);', 'plot2d[line #FF0000 (-1,0)..(1,1)]'],
    ['plot([[0,1],[2,3]], style=point, color=COLOR(RGB,0,0,1));', 'plot2d[point #0000ff (0,1)..(2,3)]'],
    ['L := dsolve({diff(x(t),t)=-x(t), x(0)=1}, x(t), numeric, output=listprocedure): X := subs(L, x(t)): plot(X, 0..1);', 'plot2d[line #FF0000 (0,1)..(1,0.368)]'],
    ["s := dsolve({diff(x(t),t)=-x(t), x(0)=1}, x(t), numeric): plot('rhs(s(t)[2])', t=0..1);", 'plot2d[line #FF0000 (0,1)..(1,0.368)]'],
    ['plot(1/x, x=0..1);', 'plot2d[line #FF0000 (0.000156,6400)..(1,1)]'],
  ],
  plot3d: [
    ['plot3d(x*y, x=0..1, y=0..1);', 'plot3d[surface 25x25 z=0..1]'],
    ['plot3d(x, x=0..1, y=0..x, grid=[5,5]);', 'plot3d[surface 5x5 z=0..1]'],
    ['plot3d(x, x=0..1, y=0..1, grid=[3,3], shading=zgrayscale, lightmodel=light1);', 'plot3d[surface 3x3 z=0..1]'],
  ],
  display: [
    ['display(plot(x, x=0..1), plot(1-x, x=0..1, color=blue));', 'plot2d[line #FF0000 (0,0)..(1,1); line #0000FF (0,1)..(1,0)]'],
    ['p := plot(x^2, x=-1..1, color=green): display([p], view=[-1..1, 0..2]);', 'plot2d[line #00FF00 (-1,1)..(1,1)]'],
    ['display([seq(plot(k*x, x=0..1), k=1..3)], insequence=true);', 'animation(3)plot2d[line #FF0000 (0,0)..(1,1)]'],
  ],
  display3d: [['display3d(plot3d(x, x=0..1, y=0..1));', 'plot3d[surface 25x25 z=0..1]']],
  animate: [
    ['animate(t*x, x=0..1, t=1..2, frames=3);', 'animation(3)plot2d[line #FF0000 (0,0)..(1,1)]'],
    ['animate(plot, [t*x, x=0..1], t=1..2, frames=2);', 'animation(2)plot2d[line #FF0000 (0,0)..(1,1)]'],
  ],
  animate3d: [['animate3d(t*x*y, x=0..1, y=0..1, t=1..2, frames=2);', 'animation(2)plot3d[surface 25x25 z=0..1]']],
  pointplot: [['pointplot([[1,2],[3,4]]);', 'plot2d[point #FF0000 (1,2)..(3,4)]']],
  pointplot3d: [['pointplot3d([[1,2,3],[4,5,6]]);', 'plot3d[point #FF0000 (1,2,3)..(4,5,6)]']],
  listplot: [['listplot([1,4,9]);', 'plot2d[line #FF0000 (1,1)..(3,9)]']],
  polarplot: [['polarplot(1, theta=0..Pi);', 'plot2d[line #FF0000 (1,0)..(-1,0)]']],
  implicitplot: [['implicitplot(x = y, x=-1..1, y=-1..1);', 'plot2d[line #FF0000 (1,1)..(-1,-1)]']],
  odeplot: [
    ['sol := dsolve({diff(x(t),t)=-x(t), x(0)=1}, x(t), numeric): odeplot(sol, [t, x(t)], 0..1);', 'plot2d[line #FF0000 (0,1)..(1,0.368)]'],
    ['s := dsolve({diff(x(t),t,t)=-x(t), x(0)=1, D(x)(0)=0}, x(t), numeric): odeplot(s, [x(t), diff(x(t),t)], 0..Pi);', 'plot2d[line #FF0000 (1,0)..(-1,0)]'],
    ['s := dsolve({diff(x(t),t)=y(t), diff(y(t),t)=-x(t), x(0)=0, y(0)=1}, {x(t), y(t)}, numeric): odeplot(s, [[t, x(t)], [t, y(t)]], -1..0);', 'plot2d[line #FF0000 (-1,-0.841)..(0,0); line #00B000 (-1,0.54)..(0,1)]'],
  ],
  fieldplot: [['fieldplot([1, 0], x=0..1, y=0..1, grid=[2,2]);', 'plot2d[line #FF0000 (-0.225,0)..(1.09,0.932)]']],
  gradplot: [['gradplot(x, x=0..1, y=0..1, grid=[2,2]);', 'plot2d[line #FF0000 (-0.225,0)..(1.09,0.932)]']],
  textplot: [['textplot([1, 2, "A"]);', 'plot2d[text "A" (1,2)]']],
  polygonplot: [['polygonplot([[0,0],[1,0],[0,1]]);', 'plot2d[polygon #FFFF00 (0,0)..(0,1)]']],
  logplot: [['logplot(10^x, x=0..2);', 'plot2d[line #FF0000 (0,1)..(2,100)]']],
  semilogplot: [['semilogplot(x, x=1..100);', 'plot2d[line #FF0000 (1,1)..(100,100)]']],
  loglogplot: [['loglogplot(x^2, x=1..10);', 'plot2d[line #FF0000 (1,1)..(10,100)]']],
  spacecurve: [['spacecurve([cos(t), sin(t), t], t=0..2*Pi);', 'plot3d[line #FF0000 (1,0,0)..(1,0,6.28)]']],
  densityplot: [['densityplot(x*y, x=0..1, y=0..1, grid=[3,3]);', 'plot2d[polygon #000000 (0,0)..(0,0.333); polygon #151515 (0.333,0)..(0.333,0.333); ... +7]']],
  complexplot: [['complexplot(x+I*x^2, x=0..1);', 'plot2d[line #FF0000 (0,0)..(1,1)]'], ['complexplot([1+I, 2-I]);', 'plot2d[line #FF0000 (1,1)..(2,-1)]']],
  arrow: [['arrow([1,1],[1,0]);', 'plot2d[line #FF0000 (1,1)..(1.7,0.85)]']],
  DEplot: [
    ['DEplot(diff(y(x),x)=x-y(x), y(x), x=0..3, [[y(0)=1]], y=-1..3, dirgrid=[2,2]);', 'plot2d[line #FF0000 (0.0636,-0.686)..(2.62,1.79); line #0000FF (0,1)..(3,2.1)]'],
    ['DEplot({diff(x(t),t)=y(t), diff(y(t),t)=-x(t)}, [x(t),y(t)], t=0..Pi, [[x(0)=1,y(0)=0]], arrows=NONE, linecolor=black);', 'plot2d[line #000000 (1,0)..(-1,0)]'],
    ['DEplot(diff(y(x),x,x)=-y(x), y(x), x=0..Pi, [[y(0)=0, D(y)(0)=1]]);', 'plot2d[line #0000FF (0,0)..(3.14,0)]'],
  ],
  phaseportrait: [['phaseportrait(diff(y(x),x)=-y(x), y(x), x=0..2, [[0,1]], arrows=NONE);', 'plot2d[line #0000FF (0,1)..(2,0.135)]']],
  dfieldplot: [['dfieldplot(diff(y(x),x)=1, y(x), x=0..1, y=0..1, dirgrid=[1,1]);', 'plot2d[line #FF0000 (0.253,0.253)..(0.673,0.525)]']],
  contourplot: [['contourplot(x+y, x=0..1, y=0..1, contours=[1], color=black);', 'plot2d[line #000000 (1,0)..(0,1)]']],
  contourplot3d: [
    ['contourplot3d(x+y, x=0..1, y=0..1, contours=[1], color=black);', 'plot3d[line #000000 (1,0,1)..(0,1,1)]'],
    ['contourplot3d(x, x=0..1, y=0..1, contours=[0.5], grid=[3,3], filled=true);', 'plot3d[surface 3x3 z=0..1; line #000000 (0.5,0,0.5)..(0.5,1,0.5)]'],
  ],
  implicitplot3d: [
    ['implicitplot3d(z = 0.5, x=0..1, y=0..1, z=0..1, grid=[2,2,2]);', 'plot3d[mesh 8 triângulos z=0.5..0.5]'],
    ['implicitplot3d((a, b, c) -> c - a, 0..1, 0..1, 0..1, grid=[2,2,2]);', 'plot3d[mesh 2 triângulos z=0..1]'],
  ],
  tubeplot: [
    ['tubeplot([t, 0, 0], t=0..1, radius=0.5, numpoints=3, tubepoints=4);', 'plot3d[surface 3x5 z=-0.5..0.5]'],
    ['tubeplot({[cos(t), sin(t), 0, t=0..2*Pi, radius=0.1], [0, 0, t, t=0..1]}, tubepoints=8);', 'plot3d[surface 50x9 z=-0.1..0.1; surface 50x9 z=0..1]'],
  ],
};

export const PLOTS: Shim[] = [
  ...COMMANDS.map(([maple, pkg], i): Shim => ({
    maple,
    pkg,
    call: plotCall(maple),
    ...(i === 0 ? { define: `${prefixLocals(DEFINE, SAMPLE_LOCALS)};\n  ${prefixLocals(ODE_DEFINE, ODE_LOCALS)}` } : {}),
    examples: EXAMPLES[maple] ?? [],
  })),
];
