/**
 * Pacote `student` do Maple 6: somas de Riemann e regras do trapézio e de Simpson.
 * O Maple devolve sempre a soma indicada (`Sum(...)`, calculada depois com `value` ou `evalf`).
 * Aqui a soma sai calculada, o que dá o mesmo número depois do `evalf`, menos quando são muitas
 * partes e o integrando ainda tem letras: aí ela fica indicada, como no Maple. Calculada na
 * hora, a soma de 1200 frações com um parâmetro levava 0,3 s, e o `subs` que viria depois, dentro
 * de um laço, não aproveitava nada dela.
 */
import { HELPER_PREFIX, INERT_SUM, SUM_INDEX, type Shim } from './types';

const P = HELPER_PREFIX;

/** Com mais partes que isto, a soma de um integrando com outras letras fica indicada. */
const INERT_ABOVE = 100;

/** `f(x=a..b[, n])` com n = 4 por padrão, como no Maple. */
function withDefaultN(name: string) {
  return (args: string[]): string | null => {
    if (args.length === 2) return `${P}${name}(${args[0]},${args[1]},4)`;
    if (args.length === 3) return `${P}${name}(${args.join(',')})`;
    return null;
  };
}

/**
 * Cabeçalho comum: v, a, b e o passo h a partir de `x = a..b` e n; `si` diz se as somas ficam
 * indicadas. O Giac tem escopo dinâmico: parâmetros e locais levam o prefixo, senão um `k` ou
 * `a` do integrando pegaria o valor daqui.
 */
const HEAD = `local ${P}sv, ${P}sa, ${P}sb, ${P}sh, ${P}sk, ${P}sj, ${P}si; ${P}sv := lhs(${P}sr); ${P}sa := op(1, rhs(${P}sr)); ${P}sb := op(2, rhs(${P}sr)); ${P}sh := (${P}sb-${P}sa)/${P}sn;
  ${P}si := 0;
  if type(${P}sn) == DOM_INT then if ${P}sn > ${INERT_ABOVE} then
    for ${P}sj in lname([${P}sf, ${P}sa, ${P}sb]) do if string(${P}sj) <> string(${P}sv) then ${P}si := 1 fi od
  fi fi;`;

/** Troca `v`, `a`, `b`, `h`, `n`, `k` e `f` do corpo de uma regra pelos nomes prefixados. */
const scoped = (body: string) => body.replace(/\b[vabhnkf]\b/g, (name) => `${P}s${name}`);

/** Soma de f no ponto `at` (que depende de k) para k de `from` a `to`. */
type Sum = (at: string, from: string, to: string) => string;
const added: Sum = (at, from, to) => `add(subs(v=${at}, f), k=${from}..${to})`;
const inert: Sum = (at, from, to) => {
  const point = at.replace(/\bk\b/g, SUM_INDEX);
  return `${INERT_SUM}(subs(v=${point}, f), ${SUM_INDEX}=${from}..${to})`;
};

function rule(name: string, body: (sum: Sum) => string, examples: [string, string][]): Shim {
  return {
    maple: name,
    pkg: 'student',
    call: withDefaultN(name),
    define: `${P}${name} := proc(${P}sf, ${P}sr, ${P}sn) ${HEAD}
      if ${P}si = 1 then return ${scoped(body(inert))} fi;
      ${scoped(body(added))} end proc`,
    examples,
    note: `com até ${INERT_ABOVE} partes, ou sem outras letras no integrando, devolve a soma calculada, não a forma indicada Sum(...) do Maple`,
  };
}

export const STUDENT: Shim[] = [
  rule('trapezoid', (sum) => `h*(subs(v=a, f)/2 + ${sum('a+k*h', '1', 'n-1')} + subs(v=b, f)/2)`, [
    ['trapezoid(x^2, x=0..1);', '11/32'],
    ['trapezoid(x^2, x=0..1, 2);', '3/8'],
    // nomes usados por dentro da regra continuam sendo do usuário
    ['trapezoid(k*x, x=0..1, 2);', '1/2*k'],
    ['trapezoid(x, x=a..b, 1);', '(-a+b)*(1/2*a+1/2*b)'],
    ['trapezoid(h*v*f*n*r*x, x=0..1, 2);', '1/2*f*h*n*r*v'],
    // muitas partes e outras letras no integrando: a soma fica indicada, como no Maple
    ['trapezoid(c*x, x=0..1, 200);', '1/200*(Sum(1/200*c*k,k=(1 .. 199))+1/2*c)'],
    ['trapezoid(x^2, x=0..1, 200);', '26667/80000'],
    ['T := trapezoid(c*x, x=0..1, 200): value(subs(c=2, T));', '1'],
    ['T := trapezoid(c*x, x=0..1, 200): evalf(subs(c=2, T));', '1.0'],
    ['ik := 3: k := 7: T := trapezoid(c*x, x=0..1, 200): value(subs(c=2*k, T));', '7'],
    ['T := trapezoid(c*x, x=0..1, 200): diff(T, c);', '1/2'],
    ['T := trapezoid(c*x, x=0..1, 200): solve(T=1, c);', '2'],
    ['T := trapezoid(c*x, x=0..1, 200): q := (T=1): solve(q, c), solve(T-1);', '2,2'],
    ['T := trapezoid(c*x, x=0..1, 200): fsolve(T=1, c);', '2.0'],
    ['T := trapezoid(c*x, x=0..1, 200): plot(T, c=0..1);', 'plot2d[line #FF0000 (0,0)..(1,0.5)]'],
  ]),
  rule('simpson', (sum) => `h/3*(subs(v=a, f) + subs(v=b, f) + 4*${sum('a+(2*k-1)*h', '1', 'n/2')} + 2*${sum('a+2*k*h', '1', 'n/2-1')})`, [
    ['simpson(x^3, x=0..2);', '4'],
    ['simplify(value(simpson(c*x^2, x=0..1, 200)) - c/3);', '0'],
  ]),
  rule('leftsum', (sum) => `h*${sum('a+k*h', '0', 'n-1')}`, [
    ['leftsum(x, x=0..1, 2);', '1/4'],
    ['value(leftsum(c*x, x=0..t, 101));', '50/101*c*t^2'],
  ]),
  rule('rightsum', (sum) => `h*${sum('a+k*h', '1', 'n')}`, [
    ['rightsum(x, x=0..1, 2);', '3/4'],
    ['value(subs(a=1, rightsum(a*x, x=0..1, 101)));', '51/101'],
  ]),
  rule('middlesum', (sum) => `h*${sum('a+(k+1/2)*h', '0', 'n-1')}`, [
    ['middlesum(x^2, x=0..1, 2);', '5/16'],
    ['value(middlesum(c, x=0..1, 101));', 'c'],
  ]),
];
