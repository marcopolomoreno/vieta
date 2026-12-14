/**
 * Gera os ícones da versão web em public/, a partir do desenho do app (src-tauri/icons/icon.svg):
 *
 *   node scripts/web-icons.mjs
 *
 * O ícone do app segue a grade do macOS (margem e sombra), que numa aba de navegador só deixaria o
 * desenho menor. Daqui saem três enquadramentos do mesmo desenho: quadrado arredondado sem margem
 * (favicon e manifest), fundo até a borda (apple-touch-icon: o iOS arredonda os cantos e pinta de
 * preto o que for transparente) e fundo até a borda com mais folga (ícone "maskable" do Android,
 * que pode ser recortado em círculo).
 */
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { frame, render, root } from './icon-frame.mjs';

const work = mkdtempSync(join(tmpdir(), 'vieta-icones-'));
const out = (name) => join(root, 'public', name);

try {
  const rounded = frame(824, 186);
  writeFileSync(out('favicon.svg'), rounded);
  copyFileSync(render(work, 'ico', rounded)('icon.ico'), out('favicon.ico'));
  const any = render(work, 'any', rounded, [192, 512]);
  copyFileSync(any('192x192.png'), out('icon-192.png'));
  copyFileSync(any('512x512.png'), out('icon-512.png'));
  copyFileSync(render(work, 'apple', frame(824, 0), [180])('180x180.png'), out('apple-touch-icon.png'));
  // área segura do "maskable": círculo com 40% do lado; o gancho do ∫ chega a ~440 do centro
  copyFileSync(render(work, 'maskable', frame(1120, 0), [512])('512x512.png'), out('icon-maskable-512.png'));
} finally {
  rmSync(work, { recursive: true, force: true });
}
