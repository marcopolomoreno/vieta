/**
 * Executor headless do corpus: roda todas as worksheets (.mws e .cws) de uma pasta com o
 * Giac WASM em Node e gera reports/corpus.md (e .json) com os comandos que falham ou não
 * existem, ordenados por frequência. Esse relatório decide a ordem dos shims da Fase 3.
 *
 *   npm run corpus                    # usa tests/corpus/
 *   npm run corpus -- pasta --timeout 30
 *
 * Cada worksheet roda numa worker thread própria (estado limpo); um grupo que passa do tempo
 * limite encerra a thread e o resto daquela worksheet é pulado.
 */
import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { assignedNames, calledFunctions, errorFunction, headCall, implicitMultiplicationNames, loadedPackages } from '../../src/compat/calls';
import { MAPLE_FUNCTIONS } from '../../src/compat/maple-names';
import { SHIM_INDEX } from '../../src/compat/shims';
import { parse as parseCws } from '../../src/formats/cws';
import { decodeText } from '../../src/formats/decode';
import { importMws } from '../../src/formats/mws/convert';
import { Engine, type StatementTrace } from '../../src/kernel/engine';
import { type Worksheet, groups } from '../../src/worksheet/model';
import { loadGiacNode } from '../../tests/helpers/giac-node';
import { type CorpusResult, type FileRecord, type StatementRecord, renderReport } from './report';

const ROOT = path.resolve(import.meta.dirname, '../..');

type Msg =
  | { type: 'meta'; version?: string; groups: number }
  | { type: 'begin'; group: number; input: string }
  | { type: 'stmt'; record: StatementRecord }
  | { type: 'packages'; packages: string[] }
  | { type: 'done' }
  | { type: 'error'; message: string };

// ---------------------------------------------------------------- thread de trabalho

async function workerMain(file: string, label: string, startGroup: number): Promise<void> {
  const post = (m: Msg) => parentPort!.postMessage(m);
  let ws: Worksheet;
  let version: string | undefined;
  try {
    const text = decodeText(new Uint8Array(readFileSync(file)));
    if (/\.mws$/i.test(file)) {
      const r = importMws(text);
      ws = r.worksheet;
      version = r.version;
    } else ws = parseCws(text);
  } catch (err) {
    post({ type: 'error', message: `não foi possível ler: ${String(err)}` });
    return;
  }
  const all = groups(ws).filter((g) => g.input.trim() !== '');
  post({ type: 'meta', version, groups: all.length });

  const giac = await loadGiacNode();
  // o corpus mistura Maple 6 e Maple moderno (que dispensa o ; final): aceita os dois
  const engine = new Engine(giac, { implicitTerminator: true });
  // nomes definidos pela própria worksheet não contam como "desconhecidos"
  const defined = new Set(all.flatMap((g) => assignedNames(g.input)));
  const known = new Map<string, boolean>();
  const isKnown = (fn: string) => {
    if (defined.has(fn) || SHIM_INDEX.byMaple.has(fn)) return true;
    if (!known.has(fn)) {
      const t = giac.caseval(`type(${fn})`);
      giac.takeLog();
      // só 'func' é função; 'symbol' é nome solto e 'integer' etc. são constantes/opções do Giac
      known.set(fn, t === 'func');
    }
    return known.get(fn)!;
  };
  const packages = new Set<string>();

  for (const [i, g] of all.entries()) {
    if (i + 1 < startGroup) continue;
    post({ type: 'begin', group: i + 1, input: g.input });
    loadedPackages(g.input).forEach((p) => packages.add(p));
    const traces: StatementTrace[] = [];
    engine.evaluate(g.input, (t) => traces.push(t));
    for (const t of traces) {
      const calls = calledFunctions(t.code);
      const head = headCall(t.code);
      // só o comando principal conta: chamadas aninhadas costumam ser funções simbólicas (y(x))
      // ...exceto quando o Giac avisa que tratou f(...) como multiplicação (f não existe)
      const unknown = [...new Set([
        ...(head && !isKnown(head.func) ? [head.name] : []),
        ...implicitMultiplicationNames(t.warnings ?? []).filter((n) => !defined.has(n)),
        // chamadas aninhadas a funções do Maple que o Giac não tem (Re(...), trapezoid(...))
        ...calls.filter((c) => MAPLE_FUNCTIONS.has(c.func) && !isKnown(c.func)).map((c) => c.name),
      ])];
      const record: StatementRecord = { file: label, group: i + 1, code: t.code, outcome: 'ok' };
      if (t.outcome === 'incomplete') record.outcome = 'incomplete';
      else if (t.outcome === 'error') {
        record.outcome = 'error';
        record.message = t.message;
        record.command = errorFunction(t.message ?? '') ??
          (t.message?.startsWith('Syntax error') ? '(erro de sintaxe)' : head?.name ?? calls[0]?.name);
      } else if (unknown.length > 0) {
        record.outcome = 'unknown';
        record.command = unknown[0];
      } else if (t.graphic) {
        record.outcome = 'graphic';
        record.command = head?.name ?? calls[0]?.name;
      }
      if (unknown.length > 0) record.unknown = unknown;
      post({ type: 'stmt', record });
    }
  }
  post({ type: 'packages', packages: [...packages] });
  post({ type: 'done' });
}

// ---------------------------------------------------------------- thread principal

function findWorksheets(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir).sort()) {
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) out.push(...findWorksheets(p));
    else if (/\.(mws|cws)$/i.test(name)) out.push(p);
  }
  return out;
}

interface Attempt {
  meta: FileRecord;
  records: StatementRecord[];
  /** Grupo em que o kernel caiu (para recomeçar no seguinte), se caiu. */
  crashedAt?: number;
}

/** Roda uma worksheet; se o kernel cair, recomeça no grupo seguinte com estado limpo. */
async function runFile(file: string, label: string, timeoutMs: number): Promise<{ meta: FileRecord; records: StatementRecord[] }> {
  const t0 = performance.now();
  const meta: FileRecord = { file: label, groups: 0, statements: 0, ms: 0, packages: [] };
  const records: StatementRecord[] = [];
  const restarts: number[] = [];
  let start = 1;
  for (;;) {
    const a = await runAttempt(file, label, timeoutMs, start);
    meta.version = a.meta.version ?? meta.version;
    meta.groups = Math.max(meta.groups, a.meta.groups);
    meta.packages = [...new Set([...meta.packages, ...a.meta.packages])];
    if (a.meta.problem) meta.problem = a.meta.problem;
    records.push(...a.records);
    if (a.crashedAt === undefined || a.crashedAt >= meta.groups) break;
    restarts.push(a.crashedAt);
    start = a.crashedAt + 1;
  }
  if (restarts.length > 0) {
    const note = `kernel caiu nos grupos ${restarts.join(', ')}; recomeçou no seguinte com as variáveis apagadas (erros depois disso podem ser consequência)`;
    meta.problem = meta.problem ? `${meta.problem}; ${note}` : note;
  }
  meta.statements = records.length;
  meta.ms = performance.now() - t0;
  return { meta, records };
}

function runAttempt(file: string, label: string, timeoutMs: number, startGroup: number): Promise<Attempt> {
  return new Promise((resolve) => {
    const meta: FileRecord = { file: label, groups: 0, statements: 0, ms: 0, packages: [] };
    const records: StatementRecord[] = [];
    let current: { group: number; input: string } | null = null;
    let timer: NodeJS.Timeout | undefined;
    let finished = false;
    // a thread não herda o carregador de TypeScript do tsx: registra pela API e importa este arquivo
    const boot = `import('tsx/esm/api').then((m) => { m.register(); return import(${JSON.stringify(import.meta.url)}); })`;
    const worker = new Worker(boot, { eval: true, workerData: { file, label, startGroup } });

    const finish = (extra?: StatementRecord, crashedAt?: number) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      if (extra) records.push(extra);
      void worker.terminate();
      resolve({ meta, records, crashedAt });
    };
    const arm = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        const c = current;
        finish(c ? { file: label, group: c.group, code: c.input, outcome: 'timeout', message: `mais de ${timeoutMs / 1000} s` } : undefined);
      }, timeoutMs);
    };

    worker.on('message', (m: Msg) => {
      switch (m.type) {
        case 'meta': meta.version = m.version; meta.groups = m.groups; arm(); break;
        case 'begin': current = { group: m.group, input: m.input }; arm(); break;
        case 'stmt': records.push(m.record); break;
        case 'packages': meta.packages = m.packages; break;
        case 'error': meta.problem = m.message; finish(); break;
        case 'done': finish(); break;
      }
    });
    worker.on('error', (err) => {
      const c = current;
      if (!c) {
        meta.problem = String(err);
        finish();
        return;
      }
      finish({ file: label, group: c.group, code: c.input, outcome: 'crash', message: String(err.message ?? err) }, c.group);
    });
    worker.on('exit', () => finish());
  });
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const ti = args.indexOf('--timeout');
  const timeoutMs = (ti >= 0 ? Number(args.splice(ti, 2)[1]) : 30) * 1000;
  const dir = path.resolve(args[0] ?? path.join(ROOT, 'tests/corpus'));
  const files = findWorksheets(dir);
  if (files.length === 0) {
    console.error(`Nenhuma worksheet (.mws/.cws) em ${dir}`);
    process.exit(1);
  }

  const result: CorpusResult = { generatedAt: new Date().toISOString().slice(0, 16).replace('T', ' '), files: [], statements: [] };
  for (const file of files) {
    const label = path.relative(dir, file);
    const { meta, records } = await runFile(file, label, timeoutMs);
    result.files.push(meta);
    result.statements.push(...records);
    const bad = records.filter((r) => r.outcome !== 'ok').length;
    console.log(`${label}: ${meta.groups} grupos, ${records.length} instruções, ${bad} com problema, ${(meta.ms / 1000).toFixed(1)} s` +
      (meta.problem ? ` — ${meta.problem}` : ''));
  }

  const outDir = path.join(ROOT, 'reports');
  mkdirSync(outDir, { recursive: true });
  writeFileSync(path.join(outDir, 'corpus.md'), renderReport(result));
  writeFileSync(path.join(outDir, 'corpus.json'), `${JSON.stringify(result, null, 1)}\n`);
  console.log(`\nRelatório: ${path.relative(process.cwd(), path.join(outDir, 'corpus.md'))}`);
}

if (isMainThread) await main();
else {
  const wd = workerData as { file: string; label: string; startGroup: number };
  await workerMain(wd.file, wd.label, wd.startGroup);
}
