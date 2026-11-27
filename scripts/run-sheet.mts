// Depuração: roda uma worksheet (.cws/.mws) no Engine e mostra cada instrução, tempo e resultado.
//   npx tsx scripts/run-sheet.mts arquivo [grupo-inicial] [grupo-final]
import { readFileSync } from 'node:fs';
import { decodeText } from '../src/formats/decode';
import { openWorksheet } from '../src/formats/import';
import { Engine } from '../src/kernel/engine';
import { groups } from '../src/worksheet/model';
import { loadGiacNode } from '../tests/helpers/giac-node';
const [file, from = '1', to = '9999'] = process.argv.slice(2);
const text = decodeText(new Uint8Array(readFileSync(file)));
const ws = openWorksheet(file, text).worksheet;
const engine = new Engine(await loadGiacNode(), { implicitTerminator: true });
const all = groups(ws).filter((g) => g.input.trim());
for (const [i, g] of all.entries()) {
  if (i + 1 > Number(to)) break;
  const quiet = i + 1 < Number(from);
  const t0 = performance.now();
  const outs = engine.evaluate(g.input, (t) => quiet || console.log(`  [${t.outcome}] ${t.code.replace(/\s+/g, ' ').slice(0, 90)}${t.result ? ` → ${t.result.replace(/\s+/g, ' ').slice(0, 160)}` : ''}${t.message ? ` ! ${t.message}` : ''}`));
  if (!quiet) console.log(`grupo ${i + 1}: ${(performance.now() - t0).toFixed(0)} ms, ${outs.length} saídas`);
}
