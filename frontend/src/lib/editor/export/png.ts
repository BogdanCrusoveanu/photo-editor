// The resolution of a PNG file, in its `pHYs` chunk, so that a print gets the right size.

/** After the 8 bytes of the signature and the 25 of `IHDR`, which is always first. */
const AFTER_IHDR = 33;

const table = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let bit = 0; bit < 8; bit++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

export function crc32(bytes: Uint8Array) {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = table[(crc ^ byte) & 0xff]! ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/** Nine bytes of data: pixels per unit across and down, and the unit, which is the metre. */
function physChunk(dpi: number) {
  const chunk = new Uint8Array(21);
  const view = new DataView(chunk.buffer);
  const perMetre = Math.round(dpi / 0.0254);
  view.setUint32(0, 9);
  chunk.set(new TextEncoder().encode('pHYs'), 4);
  view.setUint32(8, perMetre);
  view.setUint32(12, perMetre);
  view.setUint8(16, 1);
  // Over the type and the data, not the length.
  view.setUint32(17, crc32(chunk.subarray(4, 17)));
  return chunk;
}

/** The file with this resolution. For a PNG as a canvas writes it, which has none of its own. */
export function withDpi(png: Blob, dpi: number): Blob {
  return new Blob([png.slice(0, AFTER_IHDR), physChunk(dpi), png.slice(AFTER_IHDR)], {
    type: 'image/png'
  });
}
