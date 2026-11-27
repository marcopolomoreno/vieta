import type { FileWrite } from '../compat/shims/io';
import type { EngineOptions, Output } from './engine';

export type WorkerRequest = { type: 'eval'; id: number; src: string; options?: EngineOptions };

export type WorkerResponse =
  | { type: 'ready'; ms: number }
  | { type: 'result'; id: number; outputs: Output[]; files: FileWrite[]; ms: number; heapBytes: number }
  /** O módulo WASM abortou ou lançou exceção: o worker não serve mais. */
  | { type: 'fatal'; message: string };
