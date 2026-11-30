/**
 * Pacote `orthopoly` do Maple 6: polinômios de Gegenbauer (G), Hermite (H), Laguerre (L),
 * Legendre e Jacobi (P) e Chebyshev (T, U), pela recorrência de três termos. O Giac tem parte
 * deles (`legendre`, `hermite`…), com outras convenções e sem Gegenbauer nem Jacobi.
 *
 * Os nomes são letras que o usuário usa para outras coisas, por isso só valem chamados depois
 * de `with(orthopoly)` (`compat/loaded.ts`; uma atribuição do usuário os desfaz, como no Maple)
 * ou qualificados, `orthopoly[P](n, x)`.
 */
import { HELPER_PREFIX, ORTHO, type Shim } from './types';

const P = `${HELPER_PREFIX}o`;

/**
 * `calc_ortho(nome, [n, parâmetros..., x])`: p(k) = (A + B*x)*p(k-1) - C*p(k-2). Com x exato ou
 * com letras, a recorrência anda sobre os coeficientes e o polinômio é montado no fim, em x
 * (`P(2, y+1)` fica em potências de y+1). Com x decimal ela anda sobre os valores: somar os
 * coeficientes grandes de um grau alto cancelaria os dígitos todos.
 */
const RECURRENCE = `${ORTHO} := proc(${P}name, ${P}v)
  local ${P}na, ${P}n, ${P}x, ${P}a, ${P}b, ${P}f, ${P}k, ${P}i, ${P}j, ${P}p1, ${P}p2, ${P}p3, ${P}A, ${P}B, ${P}C, ${P}D, ${P}t, ${P}c, ${P}terms, ${P}r, ${P}num;
  ${P}na := size(${P}v);
  ${P}f := ${P}name;
  if ${P}f = "P" and ${P}na = 4 then ${P}f := "J" fi;
  ${P}j := 2;
  if ${P}f = "G" or (${P}f = "L" and ${P}na = 3) then ${P}j := 3 fi;
  if ${P}f = "J" then ${P}j := 4 fi;
  if ${P}na <> ${P}j then error "(in %1) wrong number of arguments", ${P}name fi;
  ${P}n := ${P}v[1];
  if ${P}n < 0 then error "(in %1) 1st argument must be a non-negative integer", ${P}name fi;
  ${P}x := ${P}v[${P}na];
  ${P}a := 0; ${P}b := 0;
  if ${P}na > 2 then ${P}a := ${P}v[2] fi;
  if ${P}na > 3 then ${P}b := ${P}v[3] fi;
  ${P}p1 := [0, 2];
  if ${P}f = "T" or ${P}f = "P" then ${P}p1 := [0, 1] fi;
  if ${P}f = "L" then ${P}p1 := [1+${P}a, -1] fi;
  if ${P}f = "G" then ${P}p1 := [0, 2*${P}a] fi;
  if ${P}f = "J" then ${P}p1 := [(${P}a-${P}b)/2, 1+(${P}a+${P}b)/2] fi;
  ${P}p2 := [1];
  ${P}num := 0;
  if type(${P}x) == type(1.5) then
    ${P}num := 1;
    ${P}p1 := [${P}p1[1] + ${P}p1[2]*${P}x];
    ${P}p2 := [1.0]
  fi;
  if ${P}n = 0 then ${P}p1 := ${P}p2 fi;
  for ${P}k from 2 to ${P}n do
    ${P}A := 0; ${P}B := 2; ${P}C := 1;
    if ${P}f = "H" then ${P}C := 2*(${P}k-1) fi;
    if ${P}f = "P" then ${P}B := (2*${P}k-1)/${P}k; ${P}C := (${P}k-1)/${P}k fi;
    if ${P}f = "L" then ${P}A := (2*${P}k+${P}a-1)/${P}k; ${P}B := -1/${P}k; ${P}C := (${P}k+${P}a-1)/${P}k fi;
    if ${P}f = "G" then ${P}B := 2*(${P}k+${P}a-1)/${P}k; ${P}C := (${P}k+2*${P}a-2)/${P}k fi;
    if ${P}f = "J" then
      ${P}t := 2*${P}k+${P}a+${P}b;
      ${P}D := 2*${P}k*(${P}k+${P}a+${P}b)*(${P}t-2);
      ${P}A := (${P}t-1)*(${P}a^2-${P}b^2)/${P}D;
      ${P}B := (${P}t-1)*${P}t*(${P}t-2)/${P}D;
      ${P}C := 2*(${P}k+${P}a-1)*(${P}k+${P}b-1)*${P}t/${P}D
    fi;
    if ${P}num = 1 then
      ${P}p3 := [(${P}A + ${P}B*${P}x)*${P}p1[1] - ${P}C*${P}p2[1]]
    else
      ${P}p3 := [];
      for ${P}i from 0 to ${P}k do
        ${P}t := 0;
        if ${P}i < size(${P}p1) then ${P}t := ${P}A*${P}p1[${P}i+1] fi;
        if ${P}i > 0 then ${P}t := ${P}t + ${P}B*${P}p1[${P}i] fi;
        if ${P}i < size(${P}p2) then ${P}t := ${P}t - ${P}C*${P}p2[${P}i+1] fi;
        ${P}p3 := append(${P}p3, normal(${P}t))
      od
    fi;
    ${P}p2 := ${P}p1; ${P}p1 := ${P}p3
  od;
  if ${P}num = 1 then return ${P}p1[1] fi;
  ${P}r := 0;
  for ${P}i from size(${P}p1)-1 to 0 by -1 do
    ${P}c := normal(${P}p1[${P}i+1]);
    if string(${P}c) <> "0" then
      ${P}terms := [${P}c];
      if type(${P}c) == DOM_SYMBOLIC then if sommet(${P}c) == '+' then ${P}terms := [op(${P}c)] fi fi;
      for ${P}t in ${P}terms do
        if ${P}i = 0 then ${P}r := ${P}r + ${P}t else ${P}r := ${P}r + ${P}t*${P}x^${P}i fi
      od
    fi
  od;
  ${P}r
end proc`;

/** Com `n` sem valor a chamada fica indicada (`P(k, y)`) e se calcula quando ele chegar. */
function polynomial(name: string, examples: [string, string][], define = ''): Shim {
  const giac = `${ORTHO}${name}`;
  return {
    maple: name,
    pkg: 'orthopoly',
    loaded: giac,
    // a lista passa por uma variável: `f([x])` com x sequência chega como lista de um elemento
    define: `${define}${giac} := proc(${P}pa) local ${P}pl; ${P}pl := [${P}pa]; if size(${P}pl) > 0 then if type(${P}pl[1]) <> DOM_INT then return '${giac}'(${P}pa) fi fi; ${ORTHO}("${name}", ${P}pl) end proc`,
    examples: examples.map(([input, output]) => [`with(orthopoly): ${input}`, output]),
    note: 'com o grau sem valor, derivar (`diff(P(k, x), x)`) dá um resultado ilegível; o `with` não vale para apelidos (`Q := P`)',
  };
}

export const ORTHOPOLY: Shim[] = [
  polynomial('G', [
    ['G(0, a, x), G(1, 1, x), G(2, 1, x);', '1,2*x,4*x^2-1'],
    ['G(2, a, y);', '2*a^2*y^2+2*a*y^2-a'],
  ], `${RECURRENCE};\n`),
  polynomial('H', [
    ['H(0, x), H(1, x), H(4, x);', '1,2*x,16*x^4-48*x^2+12'],
    ['H(3, 0.5);', '-5.0'],
    ['normal(diff(H(3, x), x) - 6*H(2, x));', '0'],
  ]),
  polynomial('L', [
    ['L(2, x);', '1/2*x^2-2*x+1'],
    ['L(3, x);', '-1/6*x^3+3/2*x^2-3*x+1'],
    ['L(2, 1, x);', '1/2*x^2-3*x+3'],
  ]),
  polynomial('P', [
    ['P(0, x), P(1, x), P(3, x);', '1,x,5/2*x^3-3/2*x'],
    ['P(2, y+1);', '3/2*(y+1)^2-1/2'],
    ['P(3, 1/2);', '-7/16'],
    ['P(3, 0.5);', '-0.4375'],
    ['P(2, 1, 1, x);', '15/4*x^2-3/4'],
    ['P(k, y);', 'P(k,y)'],
    ['a := P(k, y): k := 2: a;', '3/2*y^2-1/2'],
    ['seq(P(j, t), j=0..2);', '1,t,3/2*t^2-1/2'],
    ['diff(P(4, x), x);', '35/2*x^3-15/2*x'],
    ['int(P(3, x)^2, x=-1..1);', '2/7'],
    ['P(60, 1.0);', '1.0'],
    ['plot(P(2, x), x=0..1);', 'plot2d[line #FF0000 (0,-0.5)..(1,1)]'],
    ['P := P(2, x): P;', '3/2*x^2-1/2'],
    ['f := n -> P(n, z): f(2);', '3/2*z^2-1/2'],
  ]),
  polynomial('T', [
    ['T(4, x);', '8*x^4-8*x^2+1'],
    ['T(3, cos(u));', '-3*cos(u)+4*cos(u)^3'],
    ['T := 5: T + 1;', '6'],
    // a letra sozinha, ou redefinida, é do usuário
    ['diff(m*T^2, T);', '2*T*m'],
    ['T(x) := x+1: T(2);', '3'],
    ['T := y -> 2*y: T(4);', '8'],
    ['f := proc(T) T(2) end: f(sqrt);', 'sqrt(2)'],
  ]),
  polynomial('U', [['U(3, x);', '8*x^3-4*x']]),
];

/** `with(orthopoly)`: os nomes pedidos, cada um com o seu nome no Giac. */
export function loadOrthopoly(names: readonly string[]): [string, string][] {
  return ORTHOPOLY.filter((s) => names.includes(s.maple)).map((s) => [s.maple, s.loaded!]);
}
