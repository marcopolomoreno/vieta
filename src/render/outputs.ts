/** Desenha as saídas de um grupo: 2D centralizado (KaTeX), texto, avisos e erros. */
import katex from 'katex';
import type { Output } from '../kernel/engine';

export function renderOutputs(el: HTMLElement, outputs: Output[]): void {
  el.replaceChildren(...outputs.map(renderOne));
}

function renderOne(o: Output): HTMLElement {
  const div = document.createElement('div');
  div.className = `out out-${o.kind}`;
  if ((o.kind === 'math' || o.kind === 'print') && o.latex !== undefined) {
    // modo inline com \displaystyle: o KaTeX pode quebrar linhas longas em + - =
    katex.render(`\\displaystyle ${o.latex}`, div, { throwOnError: false, strict: 'ignore', output: 'html' });
    div.dataset.text = o.text;
    div.title = o.text;
  } else {
    div.textContent = o.text;
  }
  return div;
}
