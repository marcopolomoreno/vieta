/**
 * Pacote `student` do Maple 6: somas de Riemann e regras do trapézio e de Simpson.
 * O Maple devolve a soma inerte (`Sum(...)`, calculada depois com `value` ou `evalf`); aqui a
 * soma já sai calculada, o que dá o mesmo número depois do `evalf`.
 */
import { HELPER_PREFIX, type Shim } from './types';

const P = HELPER_PREFIX;

/** `f(x=a..b[, n])` com n = 4 por padrão, como no Maple. */
function withDefaultN(name: string) {
  return (args: string[]): string | null => {
    if (args.length === 2) return `${P}${name}(${args[0]},${args[1]},4)`;
    if (args.length === 3) return `${P}${name}(${args.join(',')})`;
    return null;
  };
}

/**
 * Cabeçalho comum: v, a, b e o passo h a partir de `x = a..b` e n. O Giac tem escopo dinâmico:
 * parâmetros e locais levam o prefixo, senão um `k` ou `a` do integrando pegaria o valor daqui.
 */
const HEAD = `local ${P}sv, ${P}sa, ${P}sb, ${P}sh, ${P}sk; ${P}sv := lhs(${P}sr); ${P}sa := op(1, rhs(${P}sr)); ${P}sb := op(2, rhs(${P}sr)); ${P}sh := (${P}sb-${P}sa)/${P}sn;`;

/** Troca `v`, `a`, `b`, `h`, `n` e `k` do corpo de uma regra pelos nomes prefixados. */
const scoped = (body: string) => body.replace(/\b[vabhnkf]\b/g, (name) => `${P}s${name}`);

function rule(name: string, body: string, examples: [string, string][]): Shim {
  return {
    maple: name,
    pkg: 'student',
    call: withDefaultN(name),
    define: `${P}${name} := proc(${P}sf, ${P}sr, ${P}sn) ${HEAD} ${scoped(body)} end proc`,
    examples,
    note: 'devolve a soma calculada, não a forma inerte Sum(...) do Maple',
  };
}

export const STUDENT: Shim[] = [
  rule('trapezoid', 'h*(subs(v=a, f)/2 + add(subs(v=a+k*h, f), k=1..n-1) + subs(v=b, f)/2)', [
    ['trapezoid(x^2, x=0..1);', '11/32'],
    ['trapezoid(x^2, x=0..1, 2);', '3/8'],
    // nomes usados por dentro da regra continuam sendo do usuário
    ['trapezoid(k*x, x=0..1, 2);', '1/2*k'],
    ['trapezoid(x, x=a..b, 1);', '(-a+b)*(1/2*a+1/2*b)'],
    ['trapezoid(h*v*f*n*r*x, x=0..1, 2);', '1/2*f*h*n*r*v'],
  ]),
  rule('simpson', 'h/3*(subs(v=a, f) + subs(v=b, f) + 4*add(subs(v=a+(2*k-1)*h, f), k=1..n/2) + 2*add(subs(v=a+2*k*h, f), k=1..n/2-1))', [
    ['simpson(x^3, x=0..2);', '4'],
  ]),
  rule('leftsum', 'h*add(subs(v=a+k*h, f), k=0..n-1)', [['leftsum(x, x=0..1, 2);', '1/4']]),
  rule('rightsum', 'h*add(subs(v=a+k*h, f), k=1..n)', [['rightsum(x, x=0..1, 2);', '3/4']]),
  rule('middlesum', 'h*add(subs(v=a+(k+1/2)*h, f), k=0..n-1)', [['middlesum(x^2, x=0..1, 2);', '5/16']]),
];
