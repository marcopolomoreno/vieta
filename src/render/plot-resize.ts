/**
 * Tamanho dos gráficos e a alça para redimensionar com o mouse (canto inferior direito).
 */
export interface PlotSize {
  w: number;
  h: number;
}

/** Tamanho inicial de um gráfico 3D (aqui, e não em plot3d.ts, que carrega o three.js). */
export const DEFAULT_SIZE_3D: PlotSize = { w: 440, h: 360 };

const MIN_W = 200;
const MIN_H = 140;
const MAX_H = 1400;

/** Ajusta o bitmap do canvas ao tamanho (em pixels de CSS) e à densidade da tela. */
export function sizeCanvas(canvas: HTMLCanvasElement, size: PlotSize): void {
  canvas.width = Math.round(size.w * devicePixelRatio);
  canvas.height = Math.round(size.h * devicePixelRatio);
  canvas.style.width = `${size.w}px`;
  canvas.style.height = `${size.h}px`;
}

/**
 * Arrastar a alça muda `size` (o objeto é guardado pelo chamador e sobrevive a novas
 * execuções do grupo) e redesenha, no máximo uma vez por quadro.
 */
export function addResizeHandle(wrap: HTMLElement, canvas: HTMLCanvasElement, size: PlotSize, redraw: () => void, done?: () => void): void {
  const handle = document.createElement('div');
  handle.className = 'plot-resize';
  handle.title = 'Arraste para redimensionar';
  wrap.append(handle);
  // no canto do desenho (abaixo dele pode haver os controles de animação)
  const place = () => {
    handle.style.left = `${size.w - 14}px`;
    handle.style.top = `${size.h - 14}px`;
  };
  place();
  let start: { x: number; y: number; w: number; h: number; k: number } | null = null;
  let pending = false;
  const schedule = () => {
    if (pending) return;
    pending = true;
    requestAnimationFrame(() => {
      pending = false;
      sizeCanvas(canvas, size);
      place();
      redraw();
    });
  };
  handle.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    e.stopPropagation();
    start = { x: e.clientX, y: e.clientY, w: size.w, h: size.h, k: centered(wrap) ? 2 : 1 };
    handle.setPointerCapture(e.pointerId);
    wrap.classList.add('resizing');
  });
  handle.addEventListener('pointermove', (e) => {
    if (!start) return;
    // não passa da largura da worksheet (sem barra de rolagem horizontal)
    const room = (wrap.parentElement?.clientWidth ?? Infinity) - 4;
    size.w = Math.round(Math.max(MIN_W, Math.min(room, start.w + start.k * (e.clientX - start.x))));
    size.h = Math.round(Math.max(MIN_H, Math.min(MAX_H, start.h + e.clientY - start.y)));
    schedule();
  });
  const end = () => {
    if (!start) return;
    const changed = start.w !== size.w || start.h !== size.h;
    start = null;
    wrap.classList.remove('resizing');
    if (changed) done?.();
  };
  handle.addEventListener('pointerup', end);
  handle.addEventListener('pointercancel', end);
  // o clique que termina o arrasto não deve mover o cursor da worksheet
  handle.addEventListener('click', (e) => e.stopPropagation());
}

/**
 * Gráfico centralizado na linha (`.out-plot`): crescer Δ na largura move cada lado só Δ/2,
 * então a borda direita só acompanha o mouse se a largura crescer o dobro do arrasto.
 */
function centered(wrap: HTMLElement): boolean {
  const parent = wrap.parentElement;
  if (!parent) return false;
  const r = wrap.getBoundingClientRect();
  const p = parent.getBoundingClientRect();
  const pad = parseFloat(getComputedStyle(parent).paddingLeft) - parseFloat(getComputedStyle(parent).paddingRight);
  return Math.abs(r.left + r.right - (p.left + p.right + pad)) < 2;
}
