/**
 * Saída impressa: `printf`, `lprint` e `print`. No Giac 1.9 o `printf` não substitui os `%`,
 * `lprint` não existe e `print(k)` num laço sai como `k:1`. Os três viram `calc_emit(...)`,
 * que guarda os argumentos já avaliados (em forma linear) numa lista global; o motor recolhe
 * a lista depois de cada instrução (`calc_take()`), o que funciona também dentro de laços e
 * procedimentos, e formata no TypeScript (`compat/printf.ts`).
 */
import { HELPER_PREFIX, type Shim } from './types';

const P = HELPER_PREFIX;

const emit = (kind: string) => (args: string[]) => `${P}emit(["${kind}",${args.join(',')}])`;

export const IO: Shim[] = [
  {
    maple: 'printf',
    call: emit('printf'),
    define: `${P}out := [];
      ${P}emit := proc(L) global ${P}out; ${P}out := [op(${P}out), map(string, L)]; NULL end proc;
      ${P}take := proc() global ${P}out; local r; r := ${P}out; ${P}out := []; r end proc`,
    examples: [
      ['printf("%d %g\\n", 3, 2.5);', '3 2.5'],
      ['for k to 2 do printf("k=%d ", k) od; printf("\\n");', 'k=1 k=2 '],
    ],
  },
  { maple: 'lprint', call: emit('lprint'), examples: [['lprint(x^2+1, y);', 'x^2+1, y']] },
  { maple: 'print', call: emit('print'), examples: [['for k to 2 do print(k^2) od;', '4']] },
];

export interface Emitted {
  kind: 'printf' | 'lprint' | 'print';
  args: { text: string; isString: boolean }[];
}

/**
 * Lê a lista devolvida por `calc_take()`: `[["\"printf\"","\"%d\n\"","3"], ...]`, em que cada
 * elemento é `string(arg)` (strings voltam entre aspas, com `""` como aspas escapadas).
 */
export function parseEmitted(raw: string): Emitted[] {
  const out: Emitted[] = [];
  let i = 0;
  const literal = (): string => {
    // posição em `"`; devolve o conteúdo com "" → "
    let s = '';
    for (i++; i < raw.length; i++) {
      if (raw[i] === '"') {
        if (raw[i + 1] === '"') { s += '"'; i++; } else { i++; break; }
      } else s += raw[i];
    }
    return s;
  };
  for (; i < raw.length; i++) {
    if (raw[i] !== '[' || i === 0) continue;
    const items: string[] = [];
    i++;
    while (i < raw.length && raw[i] !== ']') {
      if (raw[i] === '"') items.push(literal());
      else i++;
    }
    const [kind, ...rest] = items.map((v) => {
      const str = v.length >= 2 && v.startsWith('"') && v.endsWith('"');
      return { text: str ? v.slice(1, -1).replace(/""/g, '"') : v, isString: str };
    });
    if (kind && (kind.text === 'printf' || kind.text === 'lprint' || kind.text === 'print')) {
      out.push({ kind: kind.text, args: rest });
    }
  }
  return out;
}
