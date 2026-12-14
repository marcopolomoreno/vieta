/**
 * O desenho do ícone do app (src-tauri/icons/icon.svg) reenquadrado para os outros lugares (web e
 * Windows), e o `tauri icon` que o transforma em PNG. O original segue a grade do macOS.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = fileURLToPath(new URL('..', import.meta.url));
const source = readFileSync(join(root, 'src-tauri/icons/icon.svg'), 'utf8');
const gradient = source.match(/<linearGradient id="background".*?<\/linearGradient>/)?.[0];
const glyphs = source.match(/<path [^>]*\/>/g);
if (!gradient || glyphs?.length !== 3) throw new Error('icon.svg mudou: conferir o gradiente e os três contornos');

/**
 * O desenho enquadrado num quadrado de lado `side` no centro da tela; `radius` arredonda o fundo e
 * `zoom` aumenta os três sinais em relação a ele.
 */
export function frame(side, radius, zoom = 1) {
  const start = 512 - side / 2;
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${side}" height="${side}" viewBox="${start} ${start} ${side} ${side}">`,
    `  <defs>${gradient}</defs>`,
    `  <rect x="${start}" y="${start}" width="${side}" height="${side}" rx="${radius}" fill="url(#background)"/>`,
    ...(zoom === 1 ? [] : [`  <g transform="translate(512 512) scale(${zoom}) translate(-512 -512)">`]),
    ...glyphs.map((path) => `  ${path}`),
    ...(zoom === 1 ? [] : ['  </g>']),
    '</svg>',
    '',
  ].join('\n');
}

/**
 * Desenha um SVG com o `tauri icon` em `work`; sem tamanhos, sai o conjunto padrão (com o .ico).
 * Devolve o caminho de cada arquivo gerado.
 */
export function render(work, name, svg, sizes) {
  const file = join(work, `${name}.svg`);
  const dir = join(work, name);
  writeFileSync(file, svg);
  const png = sizes ? ['--png', sizes.join(',')] : [];
  // pelo node, sem npx: no Windows ele é um .cmd, que o execFileSync não executa
  const cli = join(root, 'node_modules/@tauri-apps/cli/tauri.js');
  execFileSync(process.execPath, [cli, 'icon', file, '-o', dir, ...png], { cwd: root, stdio: 'ignore' });
  return (output) => join(dir, output);
}
