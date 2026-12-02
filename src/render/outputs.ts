/** Desenha as saídas de um grupo: 2D centralizado (KaTeX), texto, gráficos, avisos e erros. */
import katex from 'katex';
import type { Output } from '../kernel/engine';
import { DEFAULT_SIZE_2D, renderPlot2D } from './plot2d';
import { DEFAULT_SIZE_3D, type PlotSize } from './plot-resize';

/**
 * Saída que não cabe nem quebrando a linha (matriz larga, fração enorme): reduz até caber, no
 * máximo a 40%, para não aparecer barra de rolagem horizontal.
 */
const MIN_ZOOM = 0.4;
const fitter = new ResizeObserver((entries) => {
  for (const { target } of entries) fit(target as HTMLElement);
});

/** LaTeX de cada saída, para redesenhar com parênteses que deixam a linha quebrar. */
const latexOf = new WeakMap<HTMLElement, string>();

function draw(div: HTMLElement, latex: string): void {
  katex.render(`\\displaystyle ${latex}`, div, { throwOnError: false, strict: 'ignore', output: 'html' });
}

/** Reduz o `.katex` até caber e devolve o zoom usado (1 = tamanho normal). */
function shrink(div: HTMLElement): number {
  const k = div.querySelector<HTMLElement>(':scope > .katex');
  if (!k) return 1;
  k.style.zoom = '';
  // .katex é inline: quem mostra a largura que sobra é o div (o que quebrou já cabe)
  const room = div.clientWidth;
  let z = 1;
  // com o zoom a linha quebra em outros pontos e a largura muda: mede de novo até caber
  for (let i = 0; i < 5 && z > MIN_ZOOM; i++) {
    const width = div.scrollWidth;
    if (width <= room + 1) break;
    z = Math.max(MIN_ZOOM, (z * room) / width - 0.005);
    k.style.zoom = String(z);
  }
  return z;
}

/**
 * Abaixo deste zoom vale tentar outro desenho: o KaTeX não quebra a linha dentro de
 * \left( … \right), e uma soma longa entre parênteses (`1/30*(cos(…)+cos(…)+…)`) ficaria miúda.
 */
const SOFT_BELOW = 0.7;

/** Largura e fonte com que cada saída foi ajustada: redesenhar muda a altura e acorda o observador. */
const fitted = new WeakMap<HTMLElement, string>();

function fit(div: HTMLElement): void {
  if (div.clientWidth === 0) return;
  const key = `${div.clientWidth}|${getComputedStyle(div).fontSize}`;
  if (fitted.get(div) === key) return;
  fitted.set(div, key);
  const latex = latexOf.get(div);
  if (latex === undefined) return;
  draw(div, latex);
  const z = shrink(div);
  if (z >= SOFT_BELOW) return;
  const soft = latex.replace(/\\left\(/g, '\\bigl(').replace(/\\right\)/g, '\\bigr)');
  if (soft === latex) return;
  // parênteses comuns deixam a linha quebrar em + e -; se não adiantar, volta ao desenho original
  draw(div, soft);
  if (shrink(div) <= z) {
    draw(div, latex);
    shrink(div);
  }
}

/** `resized`: o usuário mudou o tamanho de um gráfico (a worksheet passa a ter alterações). */
export function renderOutputs(el: HTMLElement, outputs: Output[], resized?: () => void): void {
  el.replaceChildren(...outputs.map((o) => renderOne(o, resized)));
}

export function appendOutputs(el: HTMLElement, outputs: Output[], resized?: () => void): void {
  // um a um: dezenas de milhares de argumentos numa chamada estouram a pilha
  for (const o of outputs) el.append(renderOne(o, resized));
}

function renderOne(o: Output, resized?: () => void): HTMLElement {
  const div = document.createElement('div');
  div.className = `out out-${o.kind}`;
  if (o.kind === 'plot') {
    // o tamanho só entra na saída (e no .cws) depois que o usuário o muda
    const is3d = o.plot.frames[0]?.dim === 3;
    const size: PlotSize = { ...(o.size ?? (is3d ? DEFAULT_SIZE_3D : DEFAULT_SIZE_2D)) };
    const done = () => {
      o.size = { w: size.w, h: size.h };
      resized?.();
    };
    if (is3d) {
      // three.js só é carregado quando aparece o primeiro gráfico 3D
      void import('./plot3d').then((m) => m.renderPlot3D(div, o.plot, size, done));
    } else renderPlot2D(div, o.plot, size, done);
  } else if ((o.kind === 'math' || o.kind === 'print') && o.latex !== undefined) {
    // modo inline com \displaystyle: o KaTeX pode quebrar linhas longas em + - =
    draw(div, o.latex);
    latexOf.set(div, o.latex);
    div.dataset.text = o.text;
    div.title = o.text;
    fitter.observe(div);
  } else {
    div.textContent = o.text;
  }
  return div;
}
