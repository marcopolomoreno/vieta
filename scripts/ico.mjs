/**
 * Monta um .ico com um PNG por tamanho (o formato aceita PNG desde o Windows Vista).
 * @param {{ size: number, data: Uint8Array }[]} images
 */
export function buildIco(images) {
  const header = Buffer.alloc(6 + 16 * images.length);
  header.writeUInt16LE(1, 2); // tipo: ícone
  header.writeUInt16LE(images.length, 4);
  let offset = header.length;
  images.forEach(({ size, data }, i) => {
    if (size < 1 || size > 256) throw new Error(`um .ico vai de 1 a 256 px: ${size}`);
    const at = 6 + 16 * i;
    header.writeUInt8(size % 256, at); // 0 quer dizer 256
    header.writeUInt8(size % 256, at + 1);
    header.writeUInt16LE(1, at + 4); // planos
    header.writeUInt16LE(32, at + 6); // bits por pixel
    header.writeUInt32LE(data.length, at + 8);
    header.writeUInt32LE(offset, at + 12);
    offset += data.length;
  });
  return Buffer.concat([header, ...images.map((i) => i.data)]);
}
