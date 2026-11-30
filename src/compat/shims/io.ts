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
  {
    maple: 'sprintf',
    // devolve a string dentro do próprio Giac (em laços, procedimentos, `title=sprintf(…)`), por
    // isso a formatação é refeita lá; o `format` dele segue o C em %f, %e e %g
    call: (args) => (args.length === 0 ? null : `${P}sprintf(${args[0]},[${args.slice(1).join(',')}])`),
    define: `${P}plain := proc(${P}item) local ${P}txt, ${P}at;
        ${P}txt := string(${P}item);
        ${P}at := inString(${P}txt, "__");
        while ${P}at > 0 do
          ${P}txt := mid(${P}txt, 1, ${P}at - 1) + mid(${P}txt, ${P}at + 2, size(${P}txt) - ${P}at - 1);
          ${P}at := inString(${P}txt, "__") od;
        if mid(${P}txt, 1, 1) = "+" then ${P}txt := mid(${P}txt, 2, size(${P}txt) - 1) fi;
        ${P}txt end proc;
      ${P}sprintf := proc(${P}fmt, ${P}vals)
      local ${P}out, ${P}pos, ${P}char, ${P}flags, ${P}wid, ${P}prec, ${P}next, ${P}item, ${P}num, ${P}part, ${P}isnum;
      ${P}out := ""; ${P}pos := 1; ${P}next := 1;
      while ${P}pos <= size(${P}fmt) do
        ${P}char := mid(${P}fmt, ${P}pos, 1); ${P}pos := ${P}pos + 1;
        if ${P}char <> "%" then ${P}out := ${P}out + ${P}char
        else
          ${P}flags := ""; ${P}wid := 0; ${P}prec := -1;
          while ${P}pos <= size(${P}fmt) and inString("-+ 0#", mid(${P}fmt, ${P}pos, 1)) > 0 do
            ${P}flags := ${P}flags + mid(${P}fmt, ${P}pos, 1); ${P}pos := ${P}pos + 1 od;
          if mid(${P}fmt, ${P}pos, 1) = "*" then ${P}wid := ${P}vals[${P}next]; ${P}next := ${P}next + 1; ${P}pos := ${P}pos + 1
          else while ${P}pos <= size(${P}fmt) and inString("0123456789", mid(${P}fmt, ${P}pos, 1)) > 0 do
            ${P}wid := 10*${P}wid + inString("0123456789", mid(${P}fmt, ${P}pos, 1)) - 1; ${P}pos := ${P}pos + 1 od fi;
          if mid(${P}fmt, ${P}pos, 1) = "." then
            ${P}pos := ${P}pos + 1; ${P}prec := 0;
            if mid(${P}fmt, ${P}pos, 1) = "*" then ${P}prec := ${P}vals[${P}next]; ${P}next := ${P}next + 1; ${P}pos := ${P}pos + 1
            else while ${P}pos <= size(${P}fmt) and inString("0123456789", mid(${P}fmt, ${P}pos, 1)) > 0 do
              ${P}prec := 10*${P}prec + inString("0123456789", mid(${P}fmt, ${P}pos, 1)) - 1; ${P}pos := ${P}pos + 1 od fi
          fi;
          ${P}char := mid(${P}fmt, ${P}pos, 1); ${P}pos := ${P}pos + 1;
          ${P}part := ""; ${P}isnum := 0;
          if ${P}char = "%" then ${P}part := "%"
          elif ${P}next <= size(${P}vals) then
            ${P}item := ${P}vals[${P}next]; ${P}next := ${P}next + 1;
            if ${P}char = "s" or ${P}char = "c" or ${P}char = "a" or ${P}char = "q" then
              if type(${P}item) = DOM_STRING and ${P}char <> "a" and ${P}char <> "q" then ${P}part := ${P}item
              elif type(${P}item) = DOM_STRING then ${P}part := "\\"" + ${P}item + "\\""
              else ${P}part := ${P}plain(${P}item) fi;
              if ${P}char = "s" and ${P}prec >= 0 and size(${P}part) > ${P}prec then ${P}part := mid(${P}part, 1, ${P}prec) fi;
              if ${P}char = "c" then ${P}part := mid(${P}part, 1, 1) fi
            else
              ${P}num := evalf(${P}item);
              if type(${P}item) = DOM_STRING then ${P}part := ${P}item
              elif type(${P}num) <> DOM_FLOAT and type(${P}num) <> DOM_INT then ${P}part := ${P}plain(${P}item)
              else
                ${P}isnum := 1;
                if ${P}char = "d" or ${P}char = "i" or ${P}char = "u" then
                  if type(${P}item) = DOM_INT then ${P}part := string(${P}item) else ${P}part := string(trunc(${P}num)) fi
                else
                  if ${P}prec < 0 then ${P}prec := 6 fi;
                  if ${P}char = "G" then ${P}char := "g" elif ${P}char = "E" then ${P}char := "e" fi;
                  if ${P}char = "g" and ${P}prec = 0 then ${P}prec := 1 fi;
                  ${P}part := format(${P}num, ${P}char + string(${P}prec))
                fi;
                if mid(${P}part, 1, 1) <> "-" then
                  if inString(${P}flags, "+") > 0 then ${P}part := "+" + ${P}part
                  elif inString(${P}flags, " ") > 0 then ${P}part := " " + ${P}part fi
                fi
              fi
            fi
          fi;
          if size(${P}part) < ${P}wid then
            if inString(${P}flags, "-") > 0 then
              while size(${P}part) < ${P}wid do ${P}part := ${P}part + " " od
            elif ${P}isnum = 1 and inString(${P}flags, "0") > 0 then
              if inString("+- ", mid(${P}part, 1, 1)) > 0 then
                ${P}char := mid(${P}part, 1, 1); ${P}part := mid(${P}part, 2, size(${P}part) - 1) else ${P}char := "" fi;
              while size(${P}char) + size(${P}part) < ${P}wid do ${P}part := "0" + ${P}part od;
              ${P}part := ${P}char + ${P}part
            else
              while size(${P}part) < ${P}wid do ${P}part := " " + ${P}part od
            fi
          fi;
          ${P}out := ${P}out + ${P}part
        fi
      od;
      ${P}out end proc`,
    examples: [
      ['sprintf("%d %g|%5.2f|%-4d|%+.3e", 3, 2.5, 3.14159, 7, 12345.678);', '"3 2.5| 3.14|7   |+1.235e+04"'],
      ['s := sprintf("x=%a, %s, %.4f", x^2+1, "abc", sqrt(2)): s;', '"x=x^2+1, abc, 1.4142"'],
      ['sprintf("%05d|%06.2f|%*d|100%%", -42, -1.5, 4, 7);', '"-0042|-01.50|   7|100%"'],
      ['sprintf("%s %g %d", Gamma, infinity, 2^80);', '"Gamma infinity 1208925819614629174706176"'],
    ],
    note: 'sem %x, %o e %Zg; números complexos e simbólicos saem na forma linear',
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
  // o `read` do Giac tentava baixar o arquivo e derrubava o kernel
  ...([['read', 'reading'], ['save', 'saving']] as const).map(([name, doing]): Shim => {
    const message = `(in ${name}) ${doing} files is not supported`;
    return {
      maple: name,
      // dentro de um procedimento ou laço, quem responde é o auxiliar
      giac: `${P}${name}`,
      command: true,
      native: () => ({ error: `Error, ${message}` }),
      define: `${P}${name} := proc(${P}va) error("${message}") end proc`,
      examples: [
        [name === 'read' ? 'read "a.m";' : 'save x, "a.m";', `ERRO: Error, ${message}`],
        [`${name}("a.m");`, `ERRO: Error, ${message}`],
        [`f := proc() ${name}("a.m") end: f();`, `ERRO: Error, ${message}`],
        [`for k to 2 do ${name} "a.m" od;`, `ERRO: Error, ${message}`],
      ],
    };
  }),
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
  /**
   * `show`: resultado de uma instrução dentro de laço ou `if` (`compat/echo.ts`); `about`: a
   * resposta do `about` (`shims/assume.ts`).
   */
  kind: 'printf' | 'lprint' | 'print' | 'show' | 'about' | 'file' | 'plot';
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
    if (kind && /^(printf|lprint|print|show|about|file|plot)$/.test(kind.text)) out.push({ kind: kind.text as Emitted['kind'], args: rest });
  }
  return out;
}
