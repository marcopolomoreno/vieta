/** Tabela completa de shims e os índices que o pré e o pós-processador usam. */
import { CORE } from './core';
import { DSOLVE } from './dsolve';
import { IO } from './io';
import { LINALG } from './linalg';
import { PLOTS } from './plots';
import { STUDENT } from './student';
import { HELPER_PREFIX, INERT_SUM, SUM_INDEX, type Shim } from './types';

export type { Shim } from './types';

export const SHIMS: readonly Shim[] = [...CORE, ...IO, ...DSOLVE, ...LINALG, ...STUDENT, ...PLOTS];

export interface ShimIndex {
  /** Por nome do Maple. */
  byMaple: ReadonlyMap<string, Shim>;
  /** Nome do Giac → nome do Maple (para desfazer as trocas na saída). */
  reverse: ReadonlyMap<string, string>;
  /** Definições em Giac, na ordem da tabela. */
  defines: readonly string[];
}

export function indexShims(shims: readonly Shim[]): ShimIndex {
  const byMaple = new Map<string, Shim>();
  const reverse = new Map<string, string>([[INERT_SUM, 'Sum'], [SUM_INDEX, 'k']]);
  for (const s of shims) {
    if (byMaple.has(s.maple)) throw new Error(`shim duplicado: ${s.maple}`);
    byMaple.set(s.maple, s);
    if (s.giac && s.giac !== s.maple) reverse.set(s.giac, s.maple);
    // procedimentos auxiliares que voltem sem avaliar aparecem com o nome do Maple
    if (s.define) reverse.set(HELPER_PREFIX + s.maple, s.maple);
  }
  return { byMaple, reverse, defines: shims.flatMap((s) => (s.define ? [s.define] : [])) };
}

export const SHIM_INDEX = indexShims(SHIMS);
