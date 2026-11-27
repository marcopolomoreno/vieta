import 'katex/dist/katex.min.css';
import './styles.css';
import { App } from './app';
import { commandById, installMenus } from './menu';
import { onCloseRequested, onOpenFiles } from './platform';

const $ = (id: string) => document.getElementById(id)!;
const app = new App($('tabs'), $('sheets'), $('status-left'), $('status-right'));

for (const btn of document.querySelectorAll<HTMLButtonElement>('#toolbar [data-cmd]')) {
  btn.addEventListener('mousedown', (e) => e.preventDefault()); // não rouba o foco da worksheet
  btn.addEventListener('click', () => commandById(btn.dataset.cmd!)?.run(app));
}

void installMenus(app);
void onCloseRequested(() => app.confirmDiscard());
void onOpenFiles((paths) => void app.openMany(paths));
