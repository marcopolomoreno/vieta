import v8 from 'node:v8'; v8.setFlagsFromString('--experimental-wasm-exnref'); // exceções exnref (build-giac.sh)
import { readFileSync } from 'node:fs'; import { createRequire } from 'node:module'; import path from 'node:path'; import vm from 'node:vm';
const dir = path.resolve(process.argv[2]); const g = globalThis as any; const log: string[] = [];
await new Promise<void>((res) => { g.Module = { wasmBinary: readFileSync(path.join(dir,'giac.wasm')), print: (s: string)=>log.push(s), printErr: (s: string)=>log.push(s), onAbort: (r: unknown)=>console.log('ABORT', r), onRuntimeInitialized: ()=>res() };
 g.require = createRequire(import.meta.url); g.__dirname = dir; g.__filename = path.join(dir,'giac.js'); vm.runInThisContext(readFileSync(path.join(dir,'giac.js'),'utf8')); });
g.window = { navigator: {}, innerWidth: 800, innerHeight: 600 };
const ce = g.Module.cwrap('caseval','string',['string']); ce('maple_mode(1)'); ce('Digits:=10'); log.splice(0);
for (const c of process.argv.slice(3).join(' ').split(' ;; ')) { let r; try { r = ce(c); } catch (e) { r = 'JS-THROW ' + e; } console.log(JSON.stringify(c), '=>', JSON.stringify(r), log.splice(0).join('|').slice(0,300)); }
console.log('MEM heapMB=' + (g.Module.HEAP8?.length ?? 0) / 2 ** 20 + ' rssMB=' + Math.round(process.memoryUsage().rss / 2 ** 20));
