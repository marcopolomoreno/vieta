import type { FileWrite } from '../compat/shims/io';
import type { EngineOptions, Output } from './engine';
import type { ReadContext } from './read-file';

export type WorkerRequest =
  /** Primeira mensagem: o .wasm já compilado por outro worker, se houver (evita compilar de novo). */
  | { type: 'init'; module: WebAssembly.Module | null }
  /** `files`: de onde o `readdata` lê nesta execução. */
  | { type: 'eval'; id: number; src: string; options?: EngineOptions; files: ReadContext | null };

export type WorkerResponse =
  /** `module`: o .wasm que este worker compilou, para os próximos reaproveitarem. */
  | { type: 'ready'; ms: number; module?: WebAssembly.Module }
  /** Saídas que ficaram prontas com o cálculo ainda em andamento (printf num laço). */
  | { type: 'output'; id: number; outputs: Output[] }
  /** Fim do cálculo; `outputs`: só as que não foram em mensagens `output`. */
  | { type: 'result'; id: number; outputs: Output[]; files: FileWrite[]; ms: number; heapBytes: number }
  /** O módulo WASM abortou ou lançou exceção: o worker não serve mais. */
  | { type: 'fatal'; message: string };
