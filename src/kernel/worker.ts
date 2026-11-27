/**
 * Web Worker do kernel: carrega o Giac (WASM) e executa o motor fora da thread de UI.
 * O giac.js é um script clássico cheio de globais; como este worker é um módulo ES,
 * ele é carregado por eval indireto (escopo global), que equivale a importScripts.
 */
import { Engine, installWindowStub } from './engine';
import type { WorkerRequest, WorkerResponse } from './protocol';

interface GiacModule {
  cwrap(name: string, ret: string, args: string[]): (s: string) => string;
  HEAP8?: Int8Array;
}

const post = (m: WorkerResponse) => (self as unknown as { postMessage(m: WorkerResponse): void }).postMessage(m);
const g = globalThis as unknown as { Module: Partial<GiacModule> & Record<string, unknown> };

let log: string[] = [];
let engine: Engine | null = null;

async function boot(): Promise<void> {
  const t0 = performance.now();
  await new Promise<void>((resolve, reject) => {
    g.Module = {
      locateFile: (p: string) => `/giac/${p}`,
      print: (s: string) => log.push(s),
      printErr: (s: string) => log.push(s),
      onAbort: (r: unknown) => post({ type: 'fatal', message: String(r) }),
      onRuntimeInitialized: () => {
        installWindowStub(g);
        resolve();
      },
    };
    fetch('/giac/giac.js')
      .then((r) => {
        if (!r.ok) throw new Error(`giac.js: HTTP ${r.status}`);
        return r.text();
      })
      .then((code) => (0, eval)(`${code}\n//# sourceURL=giac.js`))
      .catch(reject);
  });
  const mod = g.Module as GiacModule;
  const caseval = mod.cwrap('caseval', 'string', ['string']);
  engine = new Engine({
    caseval,
    takeLog() {
      const l = log;
      log = [];
      return l;
    },
  });
  post({ type: 'ready', ms: performance.now() - t0 });
}

self.onmessage = (e: MessageEvent<WorkerRequest>) => {
  const req = e.data;
  if (req.type !== 'eval' || !engine) return;
  const t0 = performance.now();
  try {
    const outputs = engine.evaluate(req.src, undefined, req.options);
    const heapBytes = (g.Module as GiacModule).HEAP8?.length ?? 0;
    post({ type: 'result', id: req.id, outputs, files: engine.takeFiles(), ms: performance.now() - t0, heapBytes });
  } catch (err) {
    post({ type: 'fatal', message: err instanceof Error ? err.message : String(err) });
  }
};

boot().catch((err) => post({ type: 'fatal', message: `falha ao carregar o Giac: ${String(err)}` }));
