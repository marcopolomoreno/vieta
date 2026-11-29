/** Desenha as saídas de um grupo: 2D centralizado (KaTeX), texto, gráficos, avisos e erros. */
import katex from 'katex';
import type { Output } from '../kernel/engine';
import { DEFAULT_SIZE_2D, renderPlot2D } from './plot2d';
import type { PlotSize } from './plot-resize';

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

/**
 * Tamanho de cada gráfico (o usuário pode mudar com o mouse). Fica preso à saída, que o modelo
 * guarda; quando o grupo é executado de novo, o n-ésimo gráfico herda o tamanho do n-ésimo de antes.
 */
const plotSizes = new WeakMap<Output, PlotSize>();
const shown = new WeakMap<HTMLElement, Output[]>();

export function renderOutputs(el: HTMLElement, outputs: Output[]): void {
  const before = (shown.get(el) ?? []).filter((o) => o.kind === 'plot');
  let k = 0;
  for (const o of outputs) {
    if (o.kind !== 'plot' || plotSizes.has(o)) continue;
    const inherited = before[k++] && plotSizes.get(before[k - 1]);
    const base = o.plot.frames[0]?.dim === 3 ? { w: 440, h: 360 } : DEFAULT_SIZE_2D;
    plotSizes.set(o, inherited ? { ...inherited } : { ...base });
  }
  shown.set(el, outputs);
  el.replaceChildren(...outputs.map(renderOne));
}

function renderOne(o: Output): HTMLElement {
  const div = document.createElement('div');
  div.className = `out out-${o.kind}`;
  if (o.kind === 'plot') {
    const size = plotSizes.get(o);
    if (o.plot.frames[0]?.dim === 3) {
      // three.js só é carregado quando aparece o primeiro gráfico 3D
      void import('./plot3d').then((m) => m.renderPlot3D(div, o.plot, size));
    } else renderPlot2D(div, o.plot, size);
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
