/** Tabela completa de shims e os índices que o pré e o pós-processador usam. */
import { ASSUME } from './assume';
import { MEMO } from '../memo';
import { CORE } from './core';
import { DSOLVE } from './dsolve';
import { IO } from './io';
import { LINALG } from './linalg';
import { ORTHOPOLY } from './orthopoly';
import { PLOTS } from './plots';
import { PREDICATES } from './predicates';
import { SERIES } from './series';
import { STUDENT } from './student';
import { HELPER_PREFIX, INERT_SUM, SUM_INDEX, type Shim } from './types';

export type { Shim } from './types';

export const SHIMS: readonly Shim[] = [...CORE, ...MEMO, ...SERIES, ...PREDICATES, ...ASSUME, ...IO, ...DSOLVE, ...LINALG, ...STUDENT, ...PLOTS, ...ORTHOPOLY];

export interface ShimIndex {
  /** Por nome do Maple. */
  byMaple: ReadonlyMap<string, Shim>;
  /** Nome do Giac → nome do Maple (para desfazer as trocas na saída). */
  reverse: ReadonlyMap<string, string>;
  /** `pacote[nome]` → nome no Giac dos exports que só valem com `with` (`Shim.loaded`). */
  loaded: ReadonlyMap<string, string>;
  /** Definições em Giac, na ordem da tabela. */
  defines: readonly string[];
}

export function indexShims(shims: readonly Shim[]): ShimIndex {
  const byMaple = new Map<string, Shim>();
  const reverse = new Map<string, string>([[INERT_SUM, 'Sum'], [SUM_INDEX, 'k']]);
  const loaded = new Map<string, string>();
  for (const s of shims) {
    if (s.loaded) {
      loaded.set(`${s.pkg}[${s.maple}]`, s.loaded);
      reverse.set(s.loaded, s.maple);
      continue;
    }
    if (byMaple.has(s.maple)) throw new Error(`shim duplicado: ${s.maple}`);
    byMaple.set(s.maple, s);
    if (s.giac && s.giac !== s.maple) reverse.set(s.giac, s.maple);
    // procedimentos auxiliares que voltem sem avaliar aparecem com o nome do Maple
    if (s.define) reverse.set(HELPER_PREFIX + s.maple, s.maple);
  }
  return { byMaple, reverse, loaded, defines: shims.flatMap((s) => (s.define ? [s.define] : [])) };
}

export const SHIM_INDEX = indexShims(SHIMS);
