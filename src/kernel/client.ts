/**
 * Cliente do kernel na thread de UI: fila de execução, restart e interromper.
 * O WASM não tem cancelamento, então interromper = encerrar o worker e subir outro
 * (~100 ms). As variáveis do usuário se perdem nesse caso.
 *
 * Cada aba tem o seu Kernel. Ele só sobe na primeira execução (`eager` sobe logo), e o .wasm
 * compilado pelo primeiro worker é reaproveitado pelos outros e pelos restarts.
 */
import type { FileWrite } from '../compat/shims/io';
import type { EngineOptions, Output } from './engine';
import type { WorkerRequest, WorkerResponse } from './protocol';
import type { ReadContext } from './read-file';

export interface EvalResult {
  outputs: Output[];
  /** Arquivos que a worksheet pediu para gravar (ExportMatrix, writedata). */
  files: FileWrite[];
  ms: number;
  heapBytes: number;
}

/** `failed`: o motor não carregou; a próxima execução tenta de novo. */
export type KernelStatus = 'starting' | 'ready' | 'busy' | 'failed';

interface Job {
  id: number;
  src: string;
  options?: EngineOptions;
  files: ReadContext | null;
  onOutput?(added: Output[]): void;
  /** Saídas recebidas até agora; ficam no resultado mesmo se o cálculo for interrompido. */
  partial: Output[];
  resolve(r: EvalResult): void;
}

/** O .wasm compilado pelo primeiro worker que subiu (compartilhado entre abas e restarts). */
let compiledGiac: WebAssembly.Module | null = null;

export class Kernel {
  private worker: Worker | null = null;
  private ready = false;
  private queue: Job[] = [];
  private running: Job | null = null;
  private nextId = 1;
  private listeners: ((s: KernelStatus, info?: string) => void)[] = [];
  /** Tempo de carga do último worker, em ms. */
  bootMs = 0;
  /** Aviso do último restart, repetido quando o novo worker fica pronto. */
  private notice: string | undefined;

  constructor(opts: { eager?: boolean } = {}) {
    if (opts.eager) this.spawn();
  }

  /** O worker já subiu (ou está subindo)? */
  get started(): boolean {
    return this.worker !== null;
  }

  onStatus(cb: (s: KernelStatus, info?: string) => void): void {
    this.listeners.push(cb);
  }

  get busy(): boolean {
    return this.running !== null || this.queue.length > 0;
  }

  /**
   * `onOutput` recebe as saídas que chegarem com o cálculo em andamento; elas são o começo de
   * `outputs` no resultado.
   */
  evaluate(
    src: string,
    options?: EngineOptions,
    onOutput?: (added: Output[]) => void,
    files: ReadContext | null = null,
  ): Promise<EvalResult> {
    return new Promise((resolve) => {
      this.queue.push({ id: this.nextId++, src, options, files, onOutput, partial: [], resolve });
      if (!this.worker) this.spawn();
      this.pump();
    });
  }

  /** Para o cálculo em andamento e descarta a fila. */
  interrupt(): void {
    if (!this.busy) return;
    this.finishAll([{ kind: 'warning', text: 'Warning, computation interrupted' }]);
    this.respawn('Cálculo interrompido; o kernel foi reiniciado e as variáveis foram apagadas.');
  }

  /** Reinicia o kernel do zero (botão restart). `notice` aparece no status quando ele voltar. */
  restart(notice = 'Kernel reiniciado.'): void {
    this.finishAll([{ kind: 'warning', text: 'Warning, computation interrupted' }]);
    if (this.worker) this.respawn(notice);
    else this.emit('ready', notice); // nunca subiu: não há o que apagar
  }

  /** Aba fechada: encerra o worker e libera a memória dele. */
  dispose(): void {
    this.listeners = [];
    this.finishAll([]);
    this.worker?.terminate();
    this.worker = null;
  }

  private emit(s: KernelStatus, info?: string): void {
    for (const l of this.listeners) l(s, info);
  }

  private spawn(): void {
    this.ready = false;
    this.emit('starting');
    const w = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    w.onmessage = (e: MessageEvent<WorkerResponse>) => this.onMessage(w, e.data);
    w.onerror = (e) => this.onFatal(w, e.message || 'erro no worker');
    const init: WorkerRequest = { type: 'init', module: compiledGiac };
    w.postMessage(init);
    this.worker = w;
  }

  private respawn(info: string): void {
    this.worker?.terminate();
    this.notice = info;
    this.spawn();
    this.emit('starting', info);
  }

  private onMessage(w: Worker, m: WorkerResponse): void {
    if (w !== this.worker) return; // mensagem de um worker antigo
    switch (m.type) {
      case 'ready':
        this.ready = true;
        this.bootMs = m.ms;
        compiledGiac ??= m.module ?? null;
        this.emit(this.busy ? 'busy' : 'ready', this.notice);
        this.notice = undefined;
        this.pump();
        break;
      case 'output':
        if (this.running?.id === m.id) {
          for (const o of m.outputs) this.running.partial.push(o);
          this.running.onOutput?.(m.outputs);
        }
        break;
      case 'result': {
        const job = this.running;
        this.running = null;
        if (job && job.id === m.id) {
          job.resolve({ outputs: job.partial.concat(m.outputs), files: m.files, ms: m.ms, heapBytes: m.heapBytes });
        }
        this.pump();
        if (!this.running) this.emit('ready');
        break;
      }
      case 'fatal':
        this.onFatal(w, m.message);
        break;
    }
  }

  /** O WASM morreu: devolve erro para o grupo em execução e sobe outro worker. */
  private onFatal(w: Worker, message: string): void {
    if (w !== this.worker) return;
    // antes de ficar pronto é falha de carga (WebView antigo, arquivo ausente): outro worker
    // repetiria o erro, sem parar
    if (!this.ready) return this.giveUp(message);
    const job = this.running;
    this.running = null;
    job?.resolve({
      outputs: [...job.partial, { kind: 'error', text: `Error, (in kernel) internal failure: ${message}` }],
      ms: 0,
      files: [],
      heapBytes: 0,
    });
    this.respawn('O kernel falhou e foi reiniciado; as variáveis foram apagadas.');
  }

  private giveUp(message: string): void {
    this.worker?.terminate();
    this.worker = null;
    this.notice = undefined;
    this.finishAll([{ kind: 'error', text: `Error, (in kernel) could not load the engine: ${message}` }]);
    this.emit('failed', message);
  }

  private finishAll(outputs: Output[]): void {
    const jobs = [...(this.running ? [this.running] : []), ...this.queue];
    this.running = null;
    this.queue = [];
    for (const j of jobs) j.resolve({ outputs: j.partial.concat(outputs), files: [], ms: 0, heapBytes: 0 });
  }

  /** Inicia o próximo da fila, se houver. Não anuncia "pronto" (quem chama decide). */
  private pump(): void {
    if (!this.ready || this.running || this.queue.length === 0 || !this.worker) return;
    this.running = this.queue.shift()!;
    this.emit('busy');
    const { id, src, options, files } = this.running;
    const req: WorkerRequest = { type: 'eval', id, src, options, files };
    this.worker.postMessage(req);
  }
}
