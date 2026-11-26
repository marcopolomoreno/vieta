import katex from 'katex';
import 'katex/dist/katex.min.css';
import './styles.css';

const tStart = performance.now();
const status = document.getElementById('status')!;
const sheet = document.getElementById('sheet')!;
const worker = new Worker('/giac-worker.js');
let nextId = 0;
const pending = new Map<number, (r: any) => void>();

const report = (json: string) => (window as any).__TAURI__?.core.invoke('spike_report', { json });
worker.onerror = (e) => { status.textContent = 'worker error: ' + e.message; report(JSON.stringify({ workerError: e.message, file: e.filename, line: e.lineno })); };
worker.onmessage = ({ data }) => {
  if (data.type === 'error' || data.type === 'log') { report(JSON.stringify(data)); if (data.type === 'error') status.textContent = data.msg; return; }
  if (data.type === 'ready') {
    status.textContent = `Giac pronto em ${data.ms.toFixed(0)} ms no worker (${(performance.now() - tStart).toFixed(0)} ms desde o início da página)`;
    runDemo();
  } else pending.get(data.id)?.(data), pending.delete(data.id);
};

const evalGiac = (cmd: string) => new Promise<any>((res) => { const id = nextId++; pending.set(id, res); worker.postMessage({ id, cmd }); });

function addGroup(initial = '') {
  const g = document.createElement('div'); g.className = 'group';
  const inp = document.createElement('div'); inp.className = 'input';
  const ta = document.createElement('textarea'); ta.value = initial; ta.spellcheck = false;
  const out = document.createElement('div'); out.className = 'output';
  inp.append(ta); g.append(inp, out); sheet.append(g);
  ta.addEventListener('keydown', async (e) => {
    if (e.key !== 'Enter' || e.shiftKey) return;
    e.preventDefault();
    await execute(ta.value, out);
    if (!g.nextElementSibling) addGroup().focus();
  });
  return ta;
}

async function execute(src: string, out: HTMLElement) {
  const trimmed = src.trim();
  const suppress = trimmed.endsWith(':');
  const cmd = trimmed.replace(/[;:]\s*$/, '');
  const r = await evalGiac(cmd);
  out.className = 'output';
  if (r.latex === null) { out.className = 'output error'; out.textContent = 'Error, ' + r.log.join(' ').trim(); return r; }
  if (suppress) { out.textContent = ''; return r; }
  const tex = r.latex.replace(/^"|"$/g, '').replace(/\\\\/g, '\\');
  katex.render(tex, out, { displayMode: true, throwOnError: false });
  out.insertAdjacentHTML('beforeend', `<div class="meta">${r.ms.toFixed(1)} ms · ${r.text}</div>`);
  return r;
}

async function runDemo() {
  const cmds = ['diff(sin(x)^2,x);', 'int(1/(1+x^2),x);', 'solve(x^2-2=0,x);'];
  const results: any[] = [];
  for (const c of cmds) { addGroup(c); results.push(await execute(c, sheet.lastElementChild!.querySelector('.output')!)); }
  addGroup().focus();
  (window as any).__spike = { results, readyAt: performance.now() - tStart };
  const json = JSON.stringify((window as any).__spike);
  console.log('SPIKE', json);
  (window as any).__TAURI__?.core.invoke('spike_report', { json });
}
