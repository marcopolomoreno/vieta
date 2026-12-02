/**
 * Menu de contexto dos gráficos (clique direito): copiar a imagem para a área de
 * transferência ou salvar como PNG.
 */
import { pickSaveImage, showError, writeBytes } from '../platform';

let open: HTMLElement | null = null;
let unwatch: (() => void) | null = null;

function close(): void {
  unwatch?.();
  unwatch = null;
  open?.remove();
  open = null;
}

/**
 * Fecha o menu ao clicar fora (inclusive com o botão direito), apertar Esc, rolar, redimensionar ou
 * perder o foco da janela. Os ouvintes saem junto com o menu: um `once` ficava gasto por um clique
 * dentro dele (item desabilitado) e o menu não saía mais.
 */
function watchDismiss(menu: HTMLElement): void {
  const outside = (e: Event) => { if (!menu.contains(e.target as Node)) close(); };
  const key = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
  const opts = { capture: true } as const;
  document.addEventListener('pointerdown', outside, opts);
  document.addEventListener('mousedown', outside, opts);
  document.addEventListener('contextmenu', outside, opts);
  document.addEventListener('keydown', key, opts);
  document.addEventListener('wheel', close, { capture: true, passive: true });
  window.addEventListener('scroll', close, opts);
  window.addEventListener('resize', close);
  window.addEventListener('blur', close);
  unwatch = () => {
    document.removeEventListener('pointerdown', outside, opts);
    document.removeEventListener('mousedown', outside, opts);
    document.removeEventListener('contextmenu', outside, opts);
    document.removeEventListener('keydown', key, opts);
    document.removeEventListener('wheel', close, opts);
    window.removeEventListener('scroll', close, opts);
    window.removeEventListener('resize', close);
    window.removeEventListener('blur', close);
  };
}

const pngOf = (canvas: HTMLCanvasElement) =>
  new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('imagem vazia'))), 'image/png'));

/** Item extra do menu (o zoom do gráfico 2D): `enabled` é lido a cada vez que o menu abre. */
export interface ZoomMenu {
  enabled(): boolean;
  restore(): void;
  /** Escala 1:1 (mesma unidade nos dois eixos), ligada ou desligada na hora; o 3D não tem. */
  equal?: { available(): boolean; checked(): boolean; toggle(): void };
}

export function attachPlotMenu(canvas: HTMLCanvasElement, zoom?: ZoomMenu): void {
  canvas.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    close();
    const menu = document.createElement('div');
    menu.className = 'plot-menu';
    menu.style.left = `${e.clientX}px`;
    menu.style.top = `${e.clientY}px`;
    const item = (label: string, run: () => Promise<void>, enabled = true) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = label;
      b.disabled = !enabled;
      b.addEventListener('click', () => {
        close();
        run().catch((err) => showError(`Não foi possível ${label.toLowerCase()}: ${err instanceof Error ? err.message : String(err)}`));
      });
      menu.append(b);
    };
    if (zoom) {
      item('Restaurar zoom', async () => zoom.restore(), zoom.enabled());
      const { equal } = zoom;
      if (equal) item(`${equal.checked() ? '✓ ' : ''}Escala 1:1`, async () => equal.toggle(), equal.available());
      menu.append(Object.assign(document.createElement('hr'), { className: 'plot-menu-sep' }));
    }
    item('Copiar imagem', async () => {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngOf(canvas) })]);
    });
    item('Salvar imagem como PNG…', async () => {
      const path = await pickSaveImage('grafico.png');
      if (!path) return;
      await writeBytes(path, new Uint8Array(await (await pngOf(canvas)).arrayBuffer()));
    });
    document.body.append(menu);
    open = menu;
    watchDismiss(menu);
  });
}
