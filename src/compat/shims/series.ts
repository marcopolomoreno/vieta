/**
 * `series` e `taylor` na convenção do Maple. Lá o último argumento é a ordem do erro, O(x^n)
 * (padrão: a variável `Order`, 6), e um nome sozinho (`series(f, x, n)`) quer dizer em torno de
 * 0. No Giac o último argumento é o maior expoente que aparece, e `series(f, x, 3)` expandia em
 * torno de x = 3.
 */
import { tokenize } from '../tokens';
import { HELPER_PREFIX as P, type Shim } from './types';

/** O texto tem um `=` fora de parênteses (`x = a`)? */
function isEquation(code: string): boolean {
  let depth = 0;
  for (const t of tokenize(code)) {
    if (t.text === '(' || t.text === '[' || t.text === '{') depth++;
    else if (t.text === ')' || t.text === ']' || t.text === '}') depth--;
    else if (t.text === '=' && depth === 0) return true;
  }
  return false;
}

function expansion(name: 'series' | 'taylor') {
  return (args: string[]): string | null => {
    if (args.length < 2 || args.length > 3) return null;
    const at = isEquation(args[1]) ? args[1] : `${args[1].trim()}=0`;
    return `${name}(${args[0]},${at},${P}order(${args[2] ?? 'Order'}))`;
  };
}

export const SERIES: Shim[] = [
  {
    maple: 'series',
    call: expansion('series'),
    // a ordem do Giac é um a menos (e 0 vale o padrão dele); `Order` sem valor vale 6
    define: `${P}order := proc(${P}vn) if type(${P}vn) <> DOM_INT then return 5 fi; max(1, ${P}vn - 1) end proc;`,
    examples: [
      ['series(exp(x), x=0, 3);', '1+x+1/2*x^2+x^3*order_size(x)'],
      ['series(sin(x), x, 6);', 'x-1/6*x^3+1/120*x^5+x^6*order_size(x)'],
      ['series(exp(x), x);', '1+x+1/2*x^2+1/6*x^3+1/24*x^4+1/120*x^5+x^6*order_size(x)'],
      ['Order := 3: series(exp(x), x);', '1+x+1/2*x^2+x^3*order_size(x)'],
      ['s := series(exp(x), x=0, 3): s;', '1+x+1/2*x^2+x^3*order_size(x)'],
      ['p := convert(series(exp(x), x=0, 3), polynom): subs(x=2, p);', '5'],
      // um desenvolvimento que termina não leva O(...) e sai como polinômio
      ['series(x^2+1, x=1, 5);', '(x-1)^2+2*(x-1)+2'],
    ],
    note: 'abaixo da ordem 2 sai um termo a mais; em séries com expoentes negativos o número de termos pode diferir do Maple',
  },
  {
    maple: 'taylor',
    call: expansion('taylor'),
    examples: [
      ['taylor(exp(x), x=0, 4);', '1+x+1/2*x^2+1/6*x^3+x^4*order_size(x)'],
      ['taylor(1/(1-x), x, 3);', '1+x+x^2+x^3*order_size(x)'],
    ],
  },
];
