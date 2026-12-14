/**
 * Ícones do Windows, a partir do desenho do app (src-tauri/icons/icon.svg):
 *
 *   node scripts/windows-icons.mjs                    # src-tauri/icons/icon.ico (vai no executável)
 *   node scripts/windows-icons.mjs --assets <pasta>   # as imagens do pacote MSIX (msix.ps1 chama)
 *
 * No Windows o ícone ocupa o quadrado todo, sem a margem e a sombra do macOS. Até 24 px os três
 * sinais vão um pouco maiores, senão o expoente vira um borrão.
 */
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildIco } from './ico.mjs';
import { frame, render, root } from './icon-frame.mjs';

const SMALL = 24;
/** Barra de título, barra de tarefas e Explorador, de 100% a 400% de escala. */
const ICO_SIZES = [16, 20, 24, 30, 32, 36, 40, 48, 64, 96, 256];
const TARGET_SIZES = [16, 20, 24, 30, 32, 36, 40, 48, 60, 64, 72, 80, 96, 256];
/** Imagens do pacote: tamanho em 100% de cada uma. */
const LOGOS = { StoreLogo: 50, Square44x44Logo: 44, Square150x150Logo: 150 };
const SCALES = [100, 125, 150, 200, 400];

const work = mkdtempSync(join(tmpdir(), 'vieta-icones-'));

/** PNGs dos tamanhos pedidos, cada um no desenho que lhe cabe; devolve o caminho de cada um. */
function pngs(sizes) {
  const unique = [...new Set(sizes)];
  const small = unique.filter((s) => s <= SMALL);
  const large = unique.filter((s) => s > SMALL);
  const paths = new Map();
  for (const [name, svg, list] of [['small', frame(824, 140, 1.1), small], ['large', frame(824, 186), large]]) {
    if (list.length === 0) continue;
    const out = render(work, name, svg, list);
    for (const s of list) paths.set(s, out(`${s}x${s}.png`));
  }
  return (size) => paths.get(size);
}

try {
  const at = process.argv.indexOf('--assets');
  if (at < 0) {
    const png = pngs(ICO_SIZES);
    const file = join(root, 'src-tauri/icons/icon.ico');
    writeFileSync(file, buildIco(ICO_SIZES.map((size) => ({ size, data: readFileSync(png(size)) }))));
    console.log(`${file}: ${ICO_SIZES.join(', ')} px`);
  } else {
    const dir = process.argv[at + 1];
    if (!dir) throw new Error('falta a pasta depois de --assets');
    mkdirSync(dir, { recursive: true });
    const scaled = Object.entries(LOGOS).flatMap(([name, base]) => SCALES.map((scale) => ({ name, scale, size: Math.round((base * scale) / 100) })));
    const png = pngs([...scaled.map((l) => l.size), ...TARGET_SIZES]);
    for (const { name, scale, size } of scaled) copyFileSync(png(size), join(dir, `${name}.scale-${scale}.png`));
    for (const size of TARGET_SIZES) {
      // barra de tarefas e Explorador, sem a placa do sistema
      for (const form of ['', '_altform-unplated', '_altform-lightunplated']) {
        copyFileSync(png(size), join(dir, `Square44x44Logo.targetsize-${size}${form}.png`));
      }
    }
    console.log(`${dir}: ${scaled.length + TARGET_SIZES.length * 3} imagens`);
  }
} finally {
  rmSync(work, { recursive: true, force: true });
}
