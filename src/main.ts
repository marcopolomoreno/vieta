import 'katex/dist/katex.min.css';
import './styles.css';
import { App } from './app';
import { commandById, installMenus } from './menu';
import { inTauri, onCloseRequested, onOpenFiles } from './platform';
import { onDropFiles } from './webfiles';
import { showUnsupported, supportsWasmExnref, unsupportedMessage } from './webcheck';

const $ = (id: string) => document.getElementById(id)!;
const app = new App($('tabs'), $('sheets'), $('status-left'), $('status-right'));

for (const btn of document.querySelectorAll<HTMLButtonElement>('#toolbar [data-cmd]')) {
  btn.addEventListener('mousedown', (e) => e.preventDefault()); // não rouba o foco da worksheet
  btn.addEventListener('click', () => commandById(btn.dataset.cmd!)?.run(app));
}

void installMenus(app);
void onCloseRequested(() => app.confirmDiscard(), () => app.hasUnsaved);
void onOpenFiles((paths) => void app.openMany(paths));
if (!supportsWasmExnref()) showUnsupported(unsupportedMessage(inTauri, navigator.userAgent));
if (!inTauri) {
  // o Giac é GPL: quem recebe o programa pelo navegador recebe também o caminho para o código
  const source = import.meta.env.VITE_SOURCE_URL;
  if (source) {
    const a = document.createElement('a');
    a.id = 'source-link';
    a.href = source;
    a.target = '_blank';
    a.rel = 'noopener';
    a.textContent = 'Código-fonte e licença (GPL-3.0)';
    $('status').append(a);
  }
  onDropFiles((paths) => void app.openMany(paths));
  // a aba pode ser fechada ou suspensa sem aviso: grava o rascunho já, sem esperar a pausa
  document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && app.persistDrafts());
  window.addEventListener('pagehide', () => app.persistDrafts());
}
