/**
 * Decodifica bytes de arquivos de worksheet. Arquivos .mws antigos (Maple 6 no Windows) são
 * Windows-1252, não UTF-8; acentos em português quebrariam se lidos como UTF-8.
 *
 * O Windows-1252 é decodificado à mão: o TextDecoder do Node 22 trata "windows-1252" como
 * Latin-1 e perde aspas tipográficas, travessões etc. (faixa 0x80–0x9F).
 */
const CP1252_80_9F = [
  0x20ac, 0x81, 0x201a, 0x0192, 0x201e, 0x2026, 0x2020, 0x2021, 0x02c6, 0x2030, 0x0160, 0x2039, 0x0152, 0x8d, 0x017d, 0x8f,
  0x90, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2013, 0x2014, 0x02dc, 0x2122, 0x0161, 0x203a, 0x0153, 0x9d, 0x017e, 0x0178,
];

export function decodeText(bytes: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/^﻿/, '');
  } catch {
    let out = '';
    for (const b of bytes) out += String.fromCharCode(b >= 0x80 && b <= 0x9f ? CP1252_80_9F[b - 0x80] : b);
    return out;
  }
}
