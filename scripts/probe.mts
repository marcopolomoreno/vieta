import { loadGiacNode } from '../tests/helpers/giac-node';
const g = await loadGiacNode();
g.caseval('maple_mode(1)'); g.caseval('Digits:=10'); g.takeLog();
const cmds = process.argv.slice(2).join(' ').split(' ;; ');
for (const c of cmds) {
  const r = g.caseval(c);
  const a = g.caseval('string(ans())');
  console.log(JSON.stringify(c), '=>', JSON.stringify(r), '| ans:', a, '| log:', JSON.stringify(g.takeLog()));
}
