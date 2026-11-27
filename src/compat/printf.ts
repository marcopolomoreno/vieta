/**
 * `printf` no estilo do Maple (que segue o C): %d %i %f %e %g %s %a %q %c %x %o %%, com
 * flags (- + espaço 0 #), largura e precisão (também `*`). O Giac 1.9 não substitui os `%`,
 * então os argumentos são avaliados lá e a formatação acontece aqui.
 */

export interface PrintfArg {
  /** Forma linear do valor (`2.5`, `x^2+1`) ou o conteúdo da string. */
  text: string;
  /** O argumento era uma string. */
  isString: boolean;
  /** Forma linear de evalf(valor), usada nos formatos numéricos (`sqrt(2)` → 1.414213562). */
  float?: string;
}

const SPEC = /%([-+ 0#]*)(\*|\d+)?(?:\.(\*|\d+))?([diufeEgGsaqcxXo%])/g;

export function formatPrintf(fmt: string, args: readonly PrintfArg[]): string {
  let k = 0;
  const next = (): PrintfArg | undefined => args[k++];
  return fmt.replace(SPEC, (_whole, flags: string, w?: string, p?: string, conv?: string) => {
    if (conv === '%') return '%';
    const width = w === '*' ? Number(next()?.text) : w !== undefined ? Number(w) : undefined;
    const prec = p === '*' ? Number(next()?.text) : p !== undefined ? Number(p) : undefined;
    if (conv === 'q') {
      const rest = args.slice(k).map(linear).join(', ');
      k = args.length;
      return pad(rest, width, flags);
    }
    const arg = next();
    if (!arg) return '';
    return pad(convert(conv!, arg, flags, prec), width, flags);
  });
}

const linear = (a: PrintfArg) => (a.isString ? `"${a.text}"` : a.text);

function convert(conv: string, arg: PrintfArg, flags: string, prec?: number): string {
  switch (conv) {
    case 's':
      return prec !== undefined ? arg.text.slice(0, prec) : arg.text;
    case 'a':
      return linear(arg);
    case 'c':
      return arg.text.slice(0, 1);
  }
  const x = toNumber(arg.text) ?? (arg.float !== undefined ? toNumber(arg.float) : null);
  if (x === null) return arg.text; // expressão simbólica: mostra como está
  const sign = (s: string) => (x >= 0 && !s.startsWith('-') ? (flags.includes('+') ? '+' : flags.includes(' ') ? ' ' : '') : '') + s;
  switch (conv) {
    case 'd': case 'i': case 'u':
      return sign(Math.trunc(x).toString());
    case 'x': return Math.trunc(x).toString(16);
    case 'X': return Math.trunc(x).toString(16).toUpperCase();
    case 'o': return Math.trunc(x).toString(8);
    case 'f':
      return sign(x.toFixed(prec ?? 6));
    case 'e': case 'E': {
      const s = cExp(x, prec ?? 6);
      return sign(conv === 'E' ? s.toUpperCase() : s);
    }
    case 'g': case 'G': {
      const s = cGeneral(x, prec ?? 6, flags.includes('#'));
      return sign(conv === 'G' ? s.toUpperCase() : s);
    }
  }
  return arg.text;
}

/** 1.5e3 → 1.500000e+03 (expoente com pelo menos 2 dígitos, como no C). */
function cExp(x: number, prec: number): string {
  const [m, e] = x.toExponential(prec).split('e');
  const exp = Number(e);
  return `${m}e${exp < 0 ? '-' : '+'}${String(Math.abs(exp)).padStart(2, '0')}`;
}

/** %g do C: notação fixa ou exponencial conforme o expoente, sem zeros à direita. */
function cGeneral(x: number, prec: number, keepZeros: boolean): string {
  const P = prec === 0 ? 1 : prec;
  if (x === 0) return '0';
  // o arredondamento pode mudar o expoente (9.9999995 → 10)
  const e = Number(x.toExponential(P - 1).split('e')[1]);
  const useExp = e < -4 || e >= P;
  let s = useExp ? cExp(x, P - 1) : x.toFixed(Math.max(0, P - 1 - e));
  if (!keepZeros) {
    s = useExp ? s.replace(/\.?0+e/, 'e') : s.includes('.') ? s.replace(/\.?0+$/, '') : s;
  }
  return s;
}

function pad(s: string, width: number | undefined, flags: string): string {
  if (width === undefined || s.length >= width) return s;
  if (flags.includes('-')) return s.padEnd(width);
  if (flags.includes('0') && /^[+\- ]?[\d.]/.test(s)) {
    const sign = /^[+\- ]/.test(s) ? s[0] : '';
    return sign + s.slice(sign.length).padStart(width - sign.length, '0');
  }
  return s.padStart(width);
}

/** Número a partir da forma linear do Giac: 3, -2.5, 1e-06, 3/4, -1/2. */
function toNumber(text: string): number | null {
  const t = text.trim().replace(/^\((.*)\)$/, '$1');
  if (/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(t)) return Number(t);
  const frac = /^([+-]?\d+)\/(\d+)$/.exec(t);
  if (frac) return Number(frac[1]) / Number(frac[2]);
  return null;
}
