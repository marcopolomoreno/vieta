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
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const source = readFileSync(join(root, 'src-tauri/icons/icon.svg'), 'utf8');
const gradient = source.match(/<linearGradient id="background".*?<\/linearGradient>/)?.[0];
const glyphs = source.match(/<path [^>]*\/>/g);
if (!gradient || glyphs?.length !== 3) throw new Error('icon.svg mudou: conferir o gradiente e os três contornos');

/** O desenho enquadrado num quadrado de lado `side` no centro da tela; `radius` arredonda o fundo. */
function frame(side, radius) {
  const start = 512 - side / 2;
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${side}" height="${side}" viewBox="${start} ${start} ${side} ${side}">`,
    `  <defs>${gradient}</defs>`,
    `  <rect x="${start}" y="${start}" width="${side}" height="${side}" rx="${radius}" fill="url(#background)"/>`,
    ...glyphs.map((path) => `  ${path}`),
    '</svg>',
    '',
  ].join('\n');
}

const work = mkdtempSync(join(tmpdir(), 'vieta-icones-'));
const out = (name) => join(root, 'public', name);

/** Desenha um SVG com o `tauri icon`; sem tamanhos, ele gera o conjunto padrão (com o .ico). */
function render(name, svg, sizes) {
  const file = join(work, `${name}.svg`);
  const dir = join(work, name);
  writeFileSync(file, svg);
  const png = sizes ? ['--png', sizes.join(',')] : [];
  // pelo node, sem npx: no Windows ele é um .cmd, que o execFileSync não executa
  const cli = join(root, 'node_modules/@tauri-apps/cli/tauri.js');
  execFileSync(process.execPath, [cli, 'icon', file, '-o', dir, ...png], { cwd: root, stdio: 'ignore' });
  return (output) => join(dir, output);
}

try {
  const rounded = frame(824, 186);
  writeFileSync(out('favicon.svg'), rounded);
  copyFileSync(render('ico', rounded)('icon.ico'), out('favicon.ico'));
  const any = render('any', rounded, [192, 512]);
  copyFileSync(any('192x192.png'), out('icon-192.png'));
  copyFileSync(any('512x512.png'), out('icon-512.png'));
  copyFileSync(render('apple', frame(824, 0), [180])('180x180.png'), out('apple-touch-icon.png'));
  // área segura do "maskable": círculo com 40% do lado; o gancho do ∫ chega a ~440 do centro
  copyFileSync(render('maskable', frame(1120, 0), [512])('512x512.png'), out('icon-maskable-512.png'));
} finally {
  rmSync(work, { recursive: true, force: true });
}
