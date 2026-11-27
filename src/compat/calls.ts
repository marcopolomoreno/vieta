/**
 * Análise leve de instruções Maple: que funções são chamadas e que nomes são definidos.
 * Usado pelo relatório do corpus e, na Fase 3, pela camada de shims.
 */

const KEYWORDS = new Set([
  'if', 'then', 'elif', 'else', 'fi', 'for', 'from', 'by', 'to', 'while', 'do', 'od', 'end', 'proc', 'local',
  'global', 'option', 'options', 'description', 'return', 'and', 'or', 'not', 'xor', 'implies', 'in', 'mod',
  'union', 'intersect', 'minus', 'module', 'export', 'use', 'try', 'catch', 'finally', 'error', 'break', 'next',
  'quit', 'done', 'stop', 'subset',
]);

/** Remove strings, nomes entre crases e comentários, preservando o resto. */
function stripLiterals(code: string): string {
  return code
    .replace(/"(?:[^"\\]|\\.|"")*"/g, '""')
    .replace(/`[^`]*`/g, '0') // nome entre crases: não conta como chamada
    .replace(/#[^\n]*/g, '');
}

export interface Call {
  /** Nome como aparece: `diff` ou `linalg[det]`. */
  name: string;
  /** Função efetivamente chamada (`det` em `linalg[det]`). */
  func: string;
  pkg?: string;
}

/** Funções chamadas, na ordem em que aparecem (a primeira é a mais externa à esquerda). */
export function calledFunctions(code: string): Call[] {
  const s = stripLiterals(code);
  const calls: Call[] = [];
  const re = /\b([A-Za-z_][A-Za-z0-9_]*)(?:\s*\[\s*([A-Za-z_][A-Za-z0-9_]*)\s*\])?\s*\(/g;
  for (let m = re.exec(s); m; m = re.exec(s)) {
    const [, head, sub] = m;
    // ignora chamadas sobre resultado indexado comum, como a[1](x)
    if (sub) calls.push({ name: `${head}[${sub}]`, func: sub, pkg: head });
    else if (!KEYWORDS.has(head)) calls.push({ name: head, func: head });
  }
  return calls;
}

/**
 * Comando principal da instrução: a chamada mais externa, depois de um eventual `nome :=`.
 * `x := solve(eq, x)` → solve; `plot(f(x), x=0..1)` → plot; `a + f(x)` → null.
 * Chamadas aninhadas não contam como comando: no Maple, `y(x)` ou `R(dn,dn)` dentro de outra
 * chamada costumam ser funções simbólicas, não comandos.
 */
export function headCall(code: string): Call | null {
  const s = stripLiterals(code).replace(/^\s*[A-Za-z_][A-Za-z0-9_]*\s*(?:\[[^\]]*\]\s*)?:=/, '');
  const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)(?:\s*\[\s*([A-Za-z_][A-Za-z0-9_]*)\s*\])?\s*\(/.exec(s);
  if (!m || KEYWORDS.has(m[1])) return null;
  return m[2] ? { name: `${m[1]}[${m[2]}]`, func: m[2], pkg: m[1] } : { name: m[1], func: m[1] };
}

/** Nomes definidos por atribuição (`f := ...`, `f[1] := ...`), em qualquer ponto da instrução. */
export function assignedNames(code: string): string[] {
  const s = stripLiterals(code);
  const out: string[] = [];
  const re = /\b([A-Za-z_][A-Za-z0-9_]*)\s*(?:\[[^\]]*\]\s*)?:=/g;
  for (let m = re.exec(s); m; m = re.exec(s)) out.push(m[1]);
  return out;
}

/** Pacotes carregados por `with(pkg)` ou `with(pkg, f, ...)`. */
export function loadedPackages(code: string): string[] {
  const s = stripLiterals(code);
  return [...s.matchAll(/\bwith\s*\(\s*([A-Za-z_][A-Za-z0-9_]*)/g)].map((m) => m[1]);
}

/** Nome mencionado na mensagem de erro do Maple: `Error, (in diff) ...` → `diff`. */
export function errorFunction(message: string): string | null {
  return /^Error, \(in ([^)]+)\)/.exec(message)?.[1] ?? null;
}

/**
 * Nomes que o Giac tratou como multiplicação por não conhecer a função:
 * "Warning : using implicit multiplication for (trapezoid)(x^2,...)" → trapezoid.
 */
export function implicitMultiplicationNames(warnings: string[]): string[] {
  return warnings.flatMap((w) => [...w.matchAll(/implicit multiplication for \(([A-Za-z_][A-Za-z0-9_]*)\)/g)].map((m) => m[1]));
}
