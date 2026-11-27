// Mede um build do Giac WASM em Node (carga, memória, exceções, avaliação).
// Uso: npx tsx scripts/giac-wasm/bench.mts <dir com giac.js+giac.wasm> [grupo]
// grupos: load | errors | oom | levels | odesolve | all (padrão)
// Cada caso perigoso roda num processo novo (o abort mata o módulo).
import v8 from 'node:v8'; v8.setFlagsFromString('--experimental-wasm-exnref'); // exceções exnref (build-giac.sh)
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import vm from 'node:vm';
import { installWindowStub } from '../../src/kernel/engine';

const dir = path.resolve(process.argv[2] ?? 'public/giac');
const group = process.argv[3] ?? 'all';

type Mod = { cwrap: (n: string, r: string, a: string[]) => (s: string) => string; HEAP8: Int8Array };

function load(): Promise<{ caseval: (s: string) => string; mod: Mod; log: string[]; ms: number; aborted: string[] }> {
  return new Promise((resolve, reject) => {
    const g = globalThis as Record<string, unknown>;
    const log: string[] = [];
    const aborted: string[] = [];
    const t0 = performance.now();
    g.Module = {
      wasmBinary: readFileSync(path.join(dir, 'giac.wasm')),
      print: (s: string) => log.push(s),
      printErr: (s: string) => log.push(s),
      onAbort: (r: unknown) => aborted.push(String(r)),
      onRuntimeInitialized() {
        const ms = performance.now() - t0;
        installWindowStub(g);
        const mod = g.Module as Mod;
        resolve({ caseval: mod.cwrap('caseval', 'string', ['string']), mod, log, ms, aborted });
      },
    };
    g.require = createRequire(import.meta.url);
    g.__dirname = dir;
    g.__filename = path.join(dir, 'giac.js');
    try {
      vm.runInThisContext(readFileSync(path.join(dir, 'giac.js'), 'utf8'), { filename: 'giac.js' });
    } catch (e) {
      reject(e);
    }
  });
}

const t0 = performance.now();
const G = await load();
const loadTotal = performance.now() - t0;
const heap = () => (G.mod.HEAP8?.length ?? 0) / 2 ** 20;
const rss = () => process.memoryUsage().rss / 2 ** 20;

function run(cmd: string) {
  const t = performance.now();
  let r: string;
  let a = '';
  try {
    r = G.caseval(cmd);
    a = G.caseval('string(ans())');
  } catch (e) {
    r = `JS-THROW: ${String(e).slice(0, 200)}`;
  }
  const ms = performance.now() - t;
  const log = G.log.splice(0).join(' | ').slice(0, 300);
  console.log(JSON.stringify({ cmd: cmd.slice(0, 80), r: r.slice(0, 200), ans: a.slice(0, 200), log, ms: Math.round(ms), heapMB: heap(), aborted: G.aborted.splice(0) }));
}

G.caseval('maple_mode(1)');
G.caseval('Digits:=10');
G.log.splice(0);

if (group === 'load' || group === 'all') {
  console.log(JSON.stringify({ dir, wasmMB: readFileSync(path.join(dir, 'giac.wasm')).length / 2 ** 20, jsKB: readFileSync(path.join(dir, 'giac.js')).length / 1024, initMs: Math.round(G.ms), loadTotalMs: Math.round(loadTotal), heapMB: heap(), rssMB: Math.round(rss()) }));
  run('version()');
  run('int(1/(x^4-1),x)');
  run('factor(x^10-1)');
  console.log(JSON.stringify({ after: 'basics', heapMB: heap(), rssMB: Math.round(rss()) }));
}
if (group === 'errors') {
  // entradas que abortavam o giacjs 1.9 ("Exception catching is disabled")
  for (const c of process.argv.slice(4)) run(c);
}
if (group === 'oom') {
  run('n:=0: for k from 1 to 2000 do L:=[seq(j^2+k, j=1..2000)]: n:=n+nops(L) od: n');
  run('s:=0: for k from 1 to 300000 do s:=s+k^3 od: s');
  run('ifactor(2^200-1)');
  run('M:=matrix(120,120,(i,j)->1/(i+j)): det(M)');
  console.log(JSON.stringify({ after: 'oom', heapMB: heap(), rssMB: Math.round(rss()) }));
}
if (group === 'levels' || group === 'all') {
  run('a:=b+1');
  run('b:=5');
  run('a');
  run('eval(a)');
  run('c:=d^2: d:=e+1: e:=2: c');
}
if (group === 'odesolve' || group === 'all') {
  run("dsolve({diff(x(t),t)=y(t), diff(y(t),t)=-x(t)}, {x(t),y(t)})");
  run("dsolve([diff(x(t),t)=y(t), diff(y(t),t)=-x(t), x(0)=1, y(0)=0], [x(t),y(t)])");
  run("desolve([x'=y, y'=-x], t, [x,y])");
  run("odesolve([y(t),-x(t)], t=0..1, [x,y], [1,0])");
  run("odesolve(0..1, (t,v)->[v[1],-v[0]], [1,0])");
}
