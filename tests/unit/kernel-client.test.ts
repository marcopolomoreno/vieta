import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type EvalResult, Kernel } from '../../src/kernel/client';
import type { Output } from '../../src/kernel/engine';
import type { WorkerRequest, WorkerResponse } from '../../src/kernel/protocol';

/** Worker de mentira: guarda os pedidos e deixa o teste responder. */
class FakeWorker {
  static last: FakeWorker;
  requests: WorkerRequest[] = [];
  onmessage: ((e: { data: WorkerResponse }) => void) | null = null;
  constructor() {
    FakeWorker.last = this;
  }
  postMessage(m: WorkerRequest) {
    this.requests.push(m);
  }
  terminate() {}
  reply(data: WorkerResponse) {
    this.onmessage?.({ data });
  }
}

const original = globalThis.Worker;
beforeAll(() => {
  globalThis.Worker = FakeWorker as unknown as typeof Worker;
});
afterAll(() => {
  globalThis.Worker = original;
});

const text = (t: string): Output => ({ kind: 'text', text: t });
const texts = (r: EvalResult) => r.outputs.map((o) => ('text' in o ? o.text : o.kind));

/** Um cálculo em andamento que já mandou duas linhas. */
function running() {
  const kernel = new Kernel();
  const seen: Output[] = [];
  const result = kernel.evaluate('laço', undefined, (added) => seen.push(...added));
  const worker = FakeWorker.last;
  worker.reply({ type: 'ready', ms: 1 });
  worker.reply({ type: 'output', id: 1, outputs: [text('a')] });
  worker.reply({ type: 'output', id: 1, outputs: [text('b')] });
  return { kernel, worker, result, seen };
}

describe('Kernel: saídas durante o cálculo', () => {
  it('entrega cada lote e junta tudo no resultado', async () => {
    const { worker, result, seen } = running();
    expect(seen).toEqual([text('a'), text('b')]);
    worker.reply({ type: 'result', id: 1, outputs: [text('c')], files: [], ms: 5, heapBytes: 1 });
    expect(texts(await result)).toEqual(['a', 'b', 'c']);
  });

  it('interromper mantém o que já tinha saído', async () => {
    const { kernel, result } = running();
    kernel.interrupt();
    expect(texts(await result)).toEqual(['a', 'b', 'Warning, computation interrupted']);
  });

  it('falha do kernel também', async () => {
    const { worker, result } = running();
    worker.reply({ type: 'fatal', message: 'abortou' });
    expect(texts(await result)).toEqual(['a', 'b', 'Error, (in kernel) internal failure: abortou']);
  });

  it('quem esperava na fila não herda as saídas do que rodava', async () => {
    const { kernel, result } = running();
    const next = kernel.evaluate('outro');
    kernel.interrupt();
    await result;
    expect(texts(await next)).toEqual(['Warning, computation interrupted']);
  });
});

describe('Kernel: o motor não carrega', () => {
  it('devolve o erro, não sobe outro worker e tenta de novo na próxima execução', async () => {
    const kernel = new Kernel();
    const states: string[] = [];
    kernel.onStatus((s) => states.push(s));
    const result = kernel.evaluate('1+1;');
    const first = FakeWorker.last;
    first.reply({ type: 'fatal', message: 'CompileError' });
    expect(texts(await result)).toEqual(['Error, (in kernel) could not load the engine: CompileError']);
    expect(FakeWorker.last).toBe(first);
    expect(kernel.started).toBe(false);
    expect(states.at(-1)).toBe('failed');

    void kernel.evaluate('2+2;');
    expect(FakeWorker.last).not.toBe(first);
  });
});
