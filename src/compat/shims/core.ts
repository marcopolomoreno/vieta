/**
 * Shims da biblioteca principal: nomes protegidos, funções com outro nome no Giac e
 * reescritas de chamadas (`seq(f, v in L)`, `solve` com conjunto de incógnitas).
 */
import { MAPLE_PACKAGES } from '../maple-names';
import { HELPER_PREFIX, PROTECT_SUFFIX, type Shim } from './types';

/**
 * Nomes livres no Maple (símbolos comuns em física) mas reservados no Giac: lá não se pode
 * atribuir nem indexar (`Gamma[12] := 2.5` falha), ou o nome já tem valor (`epsilon` é a
 * tolerância numérica, `pi` vira `Pi`). Ficam de fora nomes que também são funções no Maple
 * (`Beta`, `Zeta`, `col`, `diag`…) e nomes de tipo (`real`, `range`).
 */
const PROTECTED: [string, string, string][] = [
  ['Gamma', 'Gamma[12]:=2.5; Gamma[12];', '2.5'],
  ['Phi', 'Phi:=3: Phi^2;', '9'],
  ['Eta', 'Eta:=2: Eta+1;', '3'],
  ['epsilon', 'epsilon;', 'epsilon'],
  ['pi', 'pi;', 'pi'],
  ['step', 'step:=0.5: 2*step;', '1.0'],
  ['size', 'size:=4: size^2;', '16'],
  ['id', 'id:=7: id;', '7'],
  ['ker', 'ker:=1: ker;', '1'],
  ['inv', 'inv:=1: inv;', '1'],
  ['ans', 'ans:=42: ans;', '42'],
];

const protectedShims: Shim[] = PROTECTED.map(([name, input, output]) => ({
  maple: name,
  giac: name + PROTECT_SUFFIX,
  examples: [[input, output]],
}));

/**
 * `seq(f, v in L)` → `seq(f, v = [op(L)])`: o Giac 1.9 só aceita a forma com `=`, e só no seq.
 * `add`/`mul` com `in` viram a soma/produto da lista gerada pelo seq.
 */
function inForm(fn: 'seq' | 'add' | 'mul') {
  return (args: string[]): string | null => {
    if (args.length !== 2) return null;
    const m = /^(\s*[A-Za-z_][A-Za-z0-9_]*)\s+in\s+([\s\S]+)$/.exec(args[1]);
    if (!m) return null;
    const seq = `seq(${args[0]},${m[1]}=[op(${m[2].trim()})])`;
    return fn === 'seq' ? seq : `${fn}([${seq}])`;
  };
}

/**
 * `unassign('x', 'W[dc]')` → `purge`. No Giac a tabela continua existindo depois de apagar a
 * última entrada, e numa tabela toda entrada ausente vale 0 (no Maple fica `W[ab]`); por isso
 * a tabela vazia também é apagada. Os nomes vão como strings para o auxiliar (`purge` precisa
 * do nome sem avaliar, e a instrução inteira é avaliada com `eval`).
 */
function unassign(args: string[]): string | null {
  if (args.length === 0) return null;
  const items = args
    .map((a) => a.trim().replace(/^'([\s\S]*)'$/, '$1').trim())
    .map((a) => {
      const table = /^([A-Za-z_][A-Za-z0-9_]*)\s*\[/.exec(a)?.[1] ?? '';
      // sem espaços, para bater com o símbolo `W[dc]` criado nas leituras
      return `[${JSON.stringify(table ? a.replace(/\s+/g, '') : a)},"${table}"]`;
    });
  return `${HELPER_PREFIX}unassign([${items.join(',')}])`;
}

const isSet = (s: string) => /^\s*\{[\s\S]*\}\s*$/.test(s);

export const CORE: Shim[] = [
  ...protectedShims,

  {
    maple: 'with',
    // todos os shims já estão ativos; with só responde com a lista do pacote, como o Maple
    native: (args) => {
      const pkg = args[0]?.trim() ?? '';
      const exports = MAPLE_PACKAGES.get(pkg);
      if (!exports) return { error: `Error, (in with) invalid argument, ${pkg}` };
      if (args.length === 1) return { result: `[${exports.join(', ')}]` };
      const names = args.slice(1).map((a) => a.trim());
      const missing = names.find((n) => !exports.includes(n));
      return missing ? { error: `Error, (in with) ${missing} is not exported by ${pkg}` } : { result: `[${names.join(', ')}]` };
    },
    examples: [['with(student, trapezoid);', '[trapezoid]']],
  },

  {
    maple: 'Re',
    giac: 're',
    examples: [['Re(3+4*I);', '3'], ['Re(evalf(exp(I)));', '0.5403023059']],
    note: 'o Giac trata os nomes como reais: Re(a+I*b) = a',
  },
  { maple: 'Im', giac: 'im', examples: [['Im(3+4*I);', '4']] },
  {
    maple: 'conjugate',
    giac: 'conj',
    examples: [['conjugate(2+3*I);', '2-3*I']],
    note: 'o Giac trata os nomes como reais: conjugate(x+I*y) = x-I*y (o Maple deixa conjugate(x) indicado)',
  },
  { maple: 'GAMMA', giac: 'Gamma', examples: [['GAMMA(5);', '24'], ['GAMMA(1/2);', 'sqrt(Pi)']] },

  {
    maple: 'unassign',
    call: unassign,
    // "table(\n)" tem 8 caracteres: é a tabela vazia
    define: `${HELPER_PREFIX}unassign := proc(L) local k, t;
      for k from 1 to size(L) do
        expr(cat("purge(", L[k][1], ")")); t := L[k][2];
        if t <> "" then
          expr(cat("purge(\`", L[k][1], "\`)"));
          if type(expr(t))==DOM_MAP and length(string(expr(t)))<=8 then expr(cat("purge(", t, ")")) fi
        fi
      od; NULL end proc`,
    examples: [
      ["x:=3: unassign('x'): x;", 'x'],
      ["W[dc]:=5: unassign('W[dc]'): W[ab];", 'W[ab]'],
      ["W[dc]:=5: W[e]:=1: unassign('W[dc]'): W[e];", '1'],
    ],
    note: 'numa tabela do Giac, entrada não atribuída vale 0 (no Maple fica indicada)',
  },

  {
    maple: 'value',
    // sem formas inertes (Int, Sum…) ainda, value é a identidade
    call: (a) => (a.length === 1 ? `(${a[0]})` : null),
    examples: [['value(abs(-3));', '3']],
  },

  { maple: 'seq', call: inForm('seq'), examples: [['seq(v^2, v in [1,2,3]);', '1,4,9']] },
  { maple: 'add', call: inForm('add'), examples: [['add(v, v in [1,2,3]);', '6']] },
  { maple: 'mul', call: inForm('mul'), examples: [['mul(v, v in [2,3]);', '6']] },

  {
    maple: 'solve',
    // com incógnitas num conjunto o Maple devolve conjuntos: {x = 1, y = 2}, um por solução.
    // Se as incógnitas vêm numa variável (solve(sys, vars)), o auxiliar decide na hora.
    call: (args) => {
      if (args.length === 2) return `${HELPER_PREFIX}solve(${args[0]},${args[1]})`;
      if (args.length === 1 && isSet(args[0])) return `${HELPER_PREFIX}solve(${args[0]},{op(lname(${args[0]}))})`;
      return null;
    },
    // com floats na entrada o Giac resolve sistemas grandes em racionais exatos (centenas de
    // dígitos); o Maple mantém ponto flutuante, então o resultado volta por evalf
    define: `${HELPER_PREFIX}solve := proc(e, v) local r;
      if subtype(v) <> 2 then r := solve(e, v); if string(exact(e)) <> string(e) then r := evalf(r) fi; return r fi;
      r := [solve(e, v)];
      if size(r) = 0 or (size(r) = 1 and type(r[1])==DOM_LIST and size(r[1]) = 0) then return NULL fi;
      if string(exact(e)) <> string(e) then r := evalf(r) fi;
      r := map(s -> {op(s)}, r); if nops(r) = 1 then r[1] else op(r) fi end proc`,
    examples: [
      ['solve({x+y=3, x-y=1}, {x,y});', '{x=2,y=1}'],
      ['solve({x^2=4}, {x});', '{x=2},{x=-2}'],
      ['solve({x+y=1.5, x-y=0.25}, {x,y});', '{x=0.875,y=0.625}'],
      ['solve({x=1, x=2}, {x});', ''],
      ['solve(x^2-2=0, x);', '-sqrt(2),sqrt(2)'],
      ['sol := solve({x+y=3, x-y=1}, {x,y}): rhs(sol[2]);', '1'],
      ['sys := {x+y=3, x-y=1}: vars := {x,y}: sol := solve(sys, vars): rhs(sol[1]);', '2'],
    ],
  },
];
