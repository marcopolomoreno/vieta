/**
 * Uma entrada da tabela de compatibilidade Maple → Giac. Cada shim é declarativo: o
 * pré-processador (`compat/preprocess.ts`) e o pós-processador (`compat/postprocess.ts`) só
 * leem esta tabela, sem casos especiais espalhados pelo código.
 */
export interface Shim {
  /** Nome no Maple. */
  maple: string;
  /** Pacote do Maple onde o nome mora (`student`, `linalg`…); vazio = biblioteca principal. */
  pkg?: string;
  /**
   * Nome usado no Giac. Troca o nome em toda parte (chamada ou não) na entrada e destroca na
   * saída. Serve para funções com outro nome (`Re` → `re`) e para nomes livres no Maple mas
   * reservados no Giac (`Gamma` → `Gamma__`).
   */
  giac?: string;
  /**
   * Reescreve uma chamada `maple(args)`. Recebe os argumentos já traduzidos (como texto) e
   * devolve o código Giac, ou `null` para deixar a chamada como está.
   */
  call?: (args: string[]) => string | null;
  /**
   * Executa a instrução sem o Giac, quando ela é só esta chamada (`with(plots);`). Recebe os
   * argumentos originais e devolve o resultado em forma linear (vazio = NULL) ou um erro.
   */
  native?: (args: string[]) => { result: string; load?: [string, string][] } | { error: string };
  /** `native` também vale sem parênteses, como comando (`read "arquivo";`). */
  command?: boolean;
  /**
   * Nome no Giac de um export que só vale chamado depois de `with(pkg)`, ou escrito `pkg[nome]`
   * (ver `compat/loaded.ts`).
   */
  loaded?: string;
  /** Definições em linguagem Giac, carregadas no início do kernel e depois de `restart`. */
  define?: string;
  /** Testes de ouro: [entrada Maple, saída linear esperada (já no formato do Maple)]. */
  examples: [string, string][];
  /** Diferença conhecida em relação ao Maple, para a documentação. */
  note?: string;
}

/** Sufixo dos nomes protegidos: `Gamma` vira `Gamma__` no Giac. */
export const PROTECT_SUFFIX = '__';

/** Prefixo dos procedimentos auxiliares definidos em Giac (`calc_trapezoid`). */
export const HELPER_PREFIX = 'calc_';

/** Auxiliar que desfaz as sequências de um elemento (ver o shim `seq`); também usado pelo `%`. */
export const UNSEQ = `${HELPER_PREFIX}unseq`;
/** Recorrência dos polinômios ortogonais; os exports são `calc_orthoP` etc. (`orthopoly.ts`). */
export const ORTHO = `${HELPER_PREFIX}ortho`;
/** Cada ramo de um `` `if`(c, a, b) `` vira `calc_branch([…])` (ver o shim em `core.ts`). */
export const BRANCH = `${HELPER_PREFIX}branch`;
/** Auxiliar do `add` com um argumento só. */
export const ADDALL = `${HELPER_PREFIX}addall`;
/** Auxiliar que esvazia o intervalo do `seq` que anda no sentido errado. */
export const RANGE = `${HELPER_PREFIX}rng`;
/** O mesmo para `add` e `mul`: o intervalo invertido vira `1..0`. */
export const PRANGE = `${HELPER_PREFIX}prng`;

/**
 * Soma indicada do pacote student (`calc_Sum(termo, calc_ik=1..n-1)`) e o seu índice; na saída
 * aparecem `Sum` e `k`. `value` e `evalf` a calculam com o auxiliar `calc_addsum`.
 */
export const INERT_SUM = `${HELPER_PREFIX}Sum`;
export const SUM_INDEX = `${HELPER_PREFIX}ik`;
/**
 * `calc_desum(e, 0)`: calcula as somas indicadas de `e` antes de comandos que o Giac não sabe
 * aplicar a elas (derivar, resolver, desenhar). Na saída fica só o primeiro argumento.
 */
export const DESUM = `${HELPER_PREFIX}desum`;
