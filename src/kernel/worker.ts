/**
 * Web Worker do kernel: carrega o Giac (WASM) e executa o motor fora da thread de UI.
 * O giac.js é um script clássico cheio de globais; como este worker é um módulo ES,
 * ele é carregado por eval indireto (escopo global), que equivale a importScripts.
 */
import { Engine, installWindowStub } from './engine';
import type { WorkerRequest, WorkerResponse } from './protocol';
import { type ReadContext, readDataFile } from './read-file';

interface GiacModule {
  cwrap(name: string, ret: string, args: string[]): (s: string) => string;
  HEAP8?: Int8Array;
}

const post = (m: WorkerResponse) => (self as unknown as { postMessage(m: WorkerResponse): void }).postMessage(m);
const g = globalThis as unknown as { Module: Partial<GiacModule> & Record<string, unknown> };

let log: string[] = [];
let watcher: ((line: string) => boolean) | null = null;
const printed = (line: string) => {
  if (!watcher?.(line)) log.push(line);
};
let engine: Engine | null = null;
/** De onde a execução em curso lê arquivos. */
let files: ReadContext | null = null;

/**
 * Pasta do motor (giac.js e giac.wasm). No build, fica ao lado de `assets/` onde este worker mora,
 * seja qual for a pasta do site; no `vite dev`, na raiz.
 */
const GIAC_DIR = import.meta.env.DEV ? '/giac/' : new URL('../giac/', self.location.href).href;
const WASM_URL = `${GIAC_DIR}giac.wasm?v=${__GIAC_VERSION__}`;

/** Compila o .wasm (por streaming, se o servidor mandar o tipo certo). */
async function compileGiac(): Promise<WebAssembly.Module> {
  try {
    return await WebAssembly.compileStreaming(fetch(WASM_URL));
  } catch {
    const r = await fetch(WASM_URL);
    if (!r.ok) throw new Error(`giac.wasm: HTTP ${r.status}`);
    return WebAssembly.compile(await r.arrayBuffer());
  }
}

async function boot(shared: WebAssembly.Module | null): Promise<void> {
  const t0 = performance.now();
  const glue = fetch(`${GIAC_DIR}giac.js?v=${__GIAC_VERSION__}`).then((r) => {
    if (!r.ok) throw new Error(`giac.js: HTTP ${r.status}`);
    return r.text();
  });
  // cada aba tem o seu kernel; o código compilado é o mesmo para todos (só a memória é de cada um)
  const compiled = shared ?? (await compileGiac());
  await new Promise<void>((resolve, reject) => {
    g.Module = {
      locateFile: (p: string) => `${GIAC_DIR}${p}`,
      instantiateWasm: (imports: WebAssembly.Imports, done: (i: WebAssembly.Instance) => void) => {
        WebAssembly.instantiate(compiled, imports).then(done, reject);
        return {};
      },
      print: printed,
      printErr: printed,
      onAbort: (r: unknown) => post({ type: 'fatal', message: String(r) }),
      onRuntimeInitialized: () => {
        installWindowStub(g);
        resolve();
      },
    };
    glue
      .then((code) => (0, eval)(`${code}\n//# sourceURL=giac.js`))
      .catch(reject);
  });
  const mod = g.Module as GiacModule;
  const caseval = mod.cwrap('caseval', 'string', ['string']);
  // o glue do Emscripten, avaliado no escopo global, deixa o FS (disco em memória) ali
  const fs = () => (globalThis as unknown as { FS: { writeFile(path: string, text: string): void } }).FS;
  engine = new Engine(
    {
      caseval,
      takeLog() {
        const l = log;
        log = [];
        return l;
      },
      watchLog(w) {
        watcher = w;
      },
      writeFile: (path, text) => fs().writeFile(path, text),
    },
    {},
    (name) => readDataFile(name, files),
  );
  const ms = performance.now() - t0;
  try {
    post({ type: 'ready', ms, module: shared ? undefined : compiled });
  } catch {
    post({ type: 'ready', ms }); // motor JS que não passa WebAssembly.Module entre threads
  }
}

self.onmessage = (e: MessageEvent<WorkerRequest>) => {
  const req = e.data;
  if (req.type === 'init') {
    boot(req.module).catch((err) => post({ type: 'fatal', message: `falha ao carregar o Giac: ${String(err)}` }));
    return;
  }
  if (req.type !== 'eval' || !engine) return;
  const t0 = performance.now();
  files = req.files;
  try {
    // as saídas que já seguiram durante o cálculo não vão de novo no resultado
    let sent = 0;
    const outputs = engine.evaluate(req.src, undefined, req.options, (added) => {
      sent += added.length;
      post({ type: 'output', id: req.id, outputs: added });
    });
    const heapBytes = (g.Module as GiacModule).HEAP8?.length ?? 0;
    const rest = outputs.slice(sent);
    post({ type: 'result', id: req.id, outputs: rest, files: engine.takeFiles(), ms: performance.now() - t0, heapBytes });
  } catch (err) {
    post({ type: 'fatal', message: err instanceof Error ? err.message : String(err) });
  }
};
