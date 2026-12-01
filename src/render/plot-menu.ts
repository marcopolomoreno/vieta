/**
 * Menu de contexto dos gráficos (clique direito): copiar a imagem para a área de
 * transferência ou salvar como PNG.
 */
import { inTauri, pickSaveImage, showError, writeBytes } from '../platform';

let open: HTMLElement | null = null;

function close(): void {
  open?.remove();
  open = null;
}

const pngOf = (canvas: HTMLCanvasElement) =>
  new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('imagem vazia'))), 'image/png'));

/** Item extra do menu (o zoom do gráfico 2D): `enabled` é lido a cada vez que o menu abre. */
export interface ZoomMenu {
  enabled(): boolean;
  restore(): void;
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
      menu.append(Object.assign(document.createElement('hr'), { className: 'plot-menu-sep' }));
    }
    item('Copiar imagem', async () => {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngOf(canvas) })]);
    });
    item('Salvar imagem como PNG…', async () => {
      const path = await pickSaveImage('grafico.png');
      if (!path) return;
      await writeBytes(path, new Uint8Array(await (await pngOf(canvas)).arrayBuffer()));
    }, inTauri);
    document.body.append(menu);
    open = menu;
    setTimeout(() => document.addEventListener('mousedown', (ev) => { if (!menu.contains(ev.target as Node)) close(); }, { once: true }));
  });
}
