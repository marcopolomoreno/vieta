// Velocidade de um build do Giac pelo Engine, em Node: carga e mediana de 5 execuções por comando.
// Uso: CALC_GIAC_DIR=<dir> npx tsx scripts/giac-wasm/speed.mts
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { Engine } from '../../src/kernel/engine';
import { loadGiacNode } from '../../tests/helpers/giac-node';

const dir = path.resolve(process.env.CALC_GIAC_DIR ?? 'public/giac');
const t0 = performance.now();
const engine = new Engine(await loadGiacNode());
const load = performance.now() - t0;

const CASES = [
  'int(x^3*sin(x)*exp(x),x): diff(%,x):',
  'expand((x+y+z)^30):',
  'factor(x^60-1):',
  'evalf(Pi,2000):',
  "dsolve(diff(y(t),t,t)+3*diff(y(t),t)+2*y(t)=sin(t),y(t)):",
  'M:=matrix(40,40,(i,j)->1/(i+j)): det(M):',
  's:=0: for k from 1 to 20000 do s:=s+k^2 od:',
  'plot(sin(x)/x,x=-20..20):',
];
const rows: string[] = [];
for (const c of CASES) {
  const ms: number[] = [];
  for (let i = 0; i < 5; i++) {
    const t = performance.now();
    engine.evaluate(c);
    ms.push(performance.now() - t);
  }
  ms.sort((a, b) => a - b);
  rows.push(`${ms[2].toFixed(1).padStart(7)} ms  ${c}`);
}
const wasm = readFileSync(path.join(dir, 'giac.wasm')).length;
console.log(`${dir}: wasm ${(wasm / 1e6).toFixed(1)} MB, carga ${load.toFixed(0)} ms`);
console.log(rows.join('\n'));
