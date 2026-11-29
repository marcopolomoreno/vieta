/** Desenha as saídas de um grupo: 2D centralizado (KaTeX), texto, gráficos, avisos e erros. */
import katex from 'katex';
import type { Output } from '../kernel/engine';
import { renderPlot2D } from './plot2d';

/**
 * Saída que não cabe nem quebrando a linha (matriz larga, expressão entre parênteses): reduz
 * até caber, no máximo pela metade, para não aparecer barra de rolagem horizontal.
 */
const MIN_ZOOM = 0.5;
const fitter = new ResizeObserver((entries) => {
  for (const { target } of entries) fit(target as HTMLElement);
});

function fit(div: HTMLElement): void {
  const k = div.querySelector<HTMLElement>(':scope > .katex');
  if (!k || div.clientWidth === 0) return;
  k.style.zoom = '';
  // .katex é inline: quem mostra a largura que sobra é o div (o que quebrou já cabe)
  const natural = div.scrollWidth;
  const room = div.clientWidth;
  if (natural > room + 1) k.style.zoom = String(Math.max(MIN_ZOOM, room / natural));
}

export function renderOutputs(el: HTMLElement, outputs: Output[]): void {
  el.replaceChildren(...outputs.map(renderOne));
}

function renderOne(o: Output): HTMLElement {
  const div = document.createElement('div');
  div.className = `out out-${o.kind}`;
  if (o.kind === 'plot') {
    if (o.plot.frames[0]?.dim === 3) {
      // three.js só é carregado quando aparece o primeiro gráfico 3D
      void import('./plot3d').then((m) => m.renderPlot3D(div, o.plot));
    } else renderPlot2D(div, o.plot);
  } else if ((o.kind === 'math' || o.kind === 'print') && o.latex !== undefined) {
    // modo inline com \displaystyle: o KaTeX pode quebrar linhas longas em + - =
    katex.render(`\\displaystyle ${o.latex}`, div, { throwOnError: false, strict: 'ignore', output: 'html' });
    div.dataset.text = o.text;
    div.title = o.text;
    fitter.observe(div);
  } else {
    div.textContent = o.text;
  }
  return div;
}
