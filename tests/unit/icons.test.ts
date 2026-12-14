import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
// @ts-expect-error script sem tipos
import { buildIco } from '../../scripts/ico.mjs';

interface Entry { size: number; data: Buffer }

function entries(ico: Buffer): Entry[] {
  return Array.from({ length: ico.readUInt16LE(4) }, (_, i) => {
    const at = 6 + 16 * i;
    const offset = ico.readUInt32LE(at + 12);
    return { size: ico[at] || 256, data: ico.subarray(offset, offset + ico.readUInt32LE(at + 8)) };
  });
}

describe('ícone do Windows', () => {
  it('o .ico guarda cada imagem no seu lugar', () => {
    const ico: Buffer = buildIco([{ size: 16, data: Buffer.from('abc') }, { size: 256, data: Buffer.from('defgh') }]);
    expect(entries(ico).map((e) => [e.size, e.data.toString()])).toEqual([[16, 'abc'], [256, 'defgh']]);
    expect(() => buildIco([{ size: 512, data: Buffer.from('') }])).toThrow();
  });

  it('o do executável tem os tamanhos das escalas de 100% a 200%, em PNG', () => {
    const found = entries(readFileSync(new URL('../../src-tauri/icons/icon.ico', import.meta.url)));
    expect(found.map((e) => e.size)).toEqual(expect.arrayContaining([16, 20, 24, 30, 32, 40, 48, 256]));
    for (const e of found) expect(e.data.subarray(1, 4).toString()).toBe('PNG');
  });
});
