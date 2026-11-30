/**
 * Saída impressa: `printf`, `lprint` e `print`. No Giac 1.9 o `printf` não substitui os `%`,
 * `lprint` não existe e `print(k)` num laço sai como `k:1`. Os três viram `calc_emit(...)`,
 * o que funciona também dentro de laços e procedimentos; o TypeScript formata
 * (`compat/printf.ts`).
 *
 * Para as linhas de um laço longo aparecerem durante o cálculo, o `calc_emit` imprime o item
 * na hora, entre marcas, e o motor o apanha na saída do Giac (`emitReader`) enquanto o
 * `caseval` ainda roda. Gráficos e arquivos precisam de outras chamadas ao Giac: esses ficam
 * numa lista global que o motor recolhe depois da instrução (`calc_take()`), e o que for
 * impresso depois deles entra na mesma lista, para a ordem não mudar.
 */
import { listItems } from '../tokens';
import { HELPER_PREFIX, type Shim } from './types';

const P = HELPER_PREFIX;

const emit = (kind: string) => (args: string[]) => `${P}emit(["${kind}",${args.join(',')}])`;

const EMIT_OPEN = '<calc_emit>';
const EMIT_CLOSE = '</calc_emit>';

export const IO: Shim[] = [
  {
    maple: 'printf',
    // printf(fmt, a...) → ["printf", fmt, n, a1..an, evalf(a1)..evalf(an)]: %d %f %g usam o
    // valor numérico (sqrt(2) sai 1.4142), %a a forma exata. A lista é montada no laço
    // porque, dentro de proc, seq(...) numa lista vira um elemento só.
    call: (args) => (args.length === 0 ? null : `${P}printf(${args[0]},[${args.slice(1).join(',')}])`),
    define: `${P}out := [];
      ${P}emit := proc(${P}item) global ${P}out; local ${P}text;
        ${P}text := map(string, ${P}item);
        if size(${P}out) = 0 and ${P}item[1] <> "plot" and ${P}item[1] <> "file" then
          print("${EMIT_OPEN}" + string(${P}text) + "${EMIT_CLOSE}")
        else ${P}out := [op(${P}out), ${P}text] fi;
        NULL end proc;
      ${P}take := proc() global ${P}out; local r; r := ${P}out; ${P}out := []; r end proc;
      ${P}printf := proc(f, L) local R, i;
        R := ["printf", f, size(L)];
        for i from 1 to size(L) do R := [op(R), L[i]] od;
        for i from 1 to size(L) do R := [op(R), evalf(L[i])] od;
        ${P}emit(R) end proc`,
    examples: [
      ['printf("%d %g\\n", 3, 2.5);', '3 2.5'],
      ['for k to 2 do printf("k=%d ", k) od; printf("\\n");', 'k=1 k=2 '],
      ['printf("%.4f %a %g\\n", sqrt(2), sqrt(2), 1/4);', '1.4142 sqrt(2) 0.25'],
    ],
  },
  { maple: 'lprint', call: emit('lprint'), examples: [['lprint(x^2+1, y);', 'x^2+1, y']] },
  {
    maple: 'print',
    // calc_simp (compat/history.ts): a+a sai 2*a, como os resultados comuns
    call: (args) => emit('print')(args.map((a) => `${P}simp(${a})`)),
    examples: [['for k to 2 do print(k^2) od;', '4'], ['print(a+a);', '2*a']],
  },

  {
    maple: 'ExportMatrix',
    // ExportMatrix(arquivo, M, delimiter="...", ...): separado por tabulação por padrão
    call: (args) => {
      if (args.length < 2) return null;
      const delim = args.slice(2).map((a) => /^\s*delimiter\s*=\s*("(?:[^"]|"")*")\s*$/.exec(a)?.[1]).find(Boolean) ?? '"\t"';
      return `${P}export(${args[0]},${args[1]},${delim})`;
    },
    // dentro de proc, seq(...) numa lista vira um elemento só: a lista é montada no laço
    define: `${P}export := proc(f, m, d) local rows, i, L;
      if type(m)==DOM_LIST and size(m)>0 and type(m[1])==DOM_LIST then rows := m
      elif type(m)==DOM_LIST then rows := [seq([m[i]], i=1..size(m))]
      else rows := [[m]] fi;
      L := ["file", f, d];
      for i from 1 to size(rows) do L := [op(L), evalf(rows[i])] od;
      ${P}emit(L) end proc`,
    examples: [['ExportMatrix(terminal, Matrix([[1,2],[3/4,4]]));', '0.75\t4.0']],
    note: 'grava o arquivo pelo app (caminho relativo = pasta da worksheet); não devolve o número de bytes',
  },
  {
    maple: 'writedata',
    call: (args) => (args.length >= 2 ? `${P}export(${args[0]},${args[1]},"\t")` : null),
    examples: [['writedata(terminal, [[1,2],[3,4]]);', '3.0\t4.0']],
  },
];

/** Arquivo pedido por ExportMatrix/writedata, para o app gravar. */
export interface FileWrite {
  path: string;
  text: string;
}

/** Conteúdo do arquivo a partir das linhas emitidas (`[1.0,2.5]` cada). */
export function fileText(rows: string[], delimiter: string): string {
  return rows.map((r) => listItems(r).join(delimiter)).join('\n') + '\n';
}

export interface Emitted {
  /** `show`: resultado de uma instrução dentro de laço ou `if` (`compat/echo.ts`). */
  kind: 'printf' | 'lprint' | 'print' | 'show' | 'file' | 'plot';
  args: { text: string; isString: boolean }[];
}

/**
 * Apanha, entre as linhas que o Giac imprime, os itens emitidos na hora. Devolve um tratador
 * que responde `true` quando a linha é de um item (uma string com quebras de linha ocupa
 * várias) e chama `onItem` quando ele está completo.
 */
export function emitReader(onItem: (e: Emitted) => void): (line: string) => boolean {
  let pending: string | null = null;
  return (line) => {
    if (pending === null) {
      const at = line.indexOf(EMIT_OPEN);
      if (at < 0) return false;
      pending = line.slice(at + EMIT_OPEN.length);
    } else pending += `\n${line}`;
    if (pending.endsWith(EMIT_CLOSE)) {
      const list = pending.slice(0, -EMIT_CLOSE.length);
      pending = null;
      for (const e of parseEmitted(`[${list}]`)) onItem(e);
    }
    return true;
  };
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
    if (kind && /^(printf|lprint|print|show|file|plot)$/.test(kind.text)) out.push({ kind: kind.text as Emitted['kind'], args: rest });
  }
  return out;
}
