/**
 * Carrega o Giac WASM (public/giac, gerado por scripts/setup-giac.sh) em Node.
 * Usado pelos testes e, na Fase 2, pelo relatório headless do corpus.
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import v8 from 'node:v8';
import vm from 'node:vm';
import { type GiacBinding, installWindowStub } from '../../src/kernel/engine';

let cached: Promise<GiacBinding> | null = null;

// O Giac é compilado com exceções WASM no formato exnref (scripts/giac-wasm/build-giac.sh), que o
// Node 22 só aceita com esta opção. Ela vale para o processo todo e precisa vir antes de compilar.
v8.setFlagsFromString('--experimental-wasm-exnref');

export function loadGiacNode(): Promise<GiacBinding> {
  cached ??= new Promise((resolve, reject) => {
    // CALC_GIAC_DIR: outro build do Giac (comparar versões; docs/spike-giac-wasm.md)
    const dir = path.resolve(process.env.CALC_GIAC_DIR ?? path.join(import.meta.dirname, '../../public/giac'));
    const g = globalThis as Record<string, unknown>;
    let log: string[] = [];
    let watcher: ((line: string) => boolean) | null = null;
    const printed = (s: string) => {
      if (!watcher?.(s)) log.push(s);
    };
    g.Module = {
      wasmBinary: readFileSync(path.join(dir, 'giac.wasm')),
      print: printed,
      printErr: printed,
      onAbort: (r: unknown) => reject(new Error(`Giac abortou: ${String(r)}`)),
      onRuntimeInitialized() {
        installWindowStub(g);
        const mod = g.Module as { cwrap: (n: string, r: string, a: string[]) => (s: string) => string };
        const caseval = mod.cwrap('caseval', 'string', ['string']);
        resolve({
          caseval,
          takeLog() {
            const l = log;
            log = [];
            return l;
          },
          watchLog(w) {
            watcher = w;
          },
          writeFile(file, text) {
            (globalThis as unknown as { FS: { writeFile(p: string, t: string): void } }).FS.writeFile(file, text);
          },
        });
      },
    };
    // o glue do Emscripten espera estas globais no modo Node
    g.require = createRequire(import.meta.url);
    g.__dirname = dir;
    g.__filename = path.join(dir, 'giac.js');
    vm.runInThisContext(readFileSync(path.join(dir, 'giac.js'), 'utf8'), { filename: 'giac.js' });
  });
  return cached;
}
