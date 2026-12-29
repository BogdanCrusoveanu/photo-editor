import { describe, expect, test } from 'vitest';
import { crc32, withDpi } from './png.ts';

/** A real file of one pixel. */
const PIXEL =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

/** The chunks of a file, with their checksums checked. */
function chunks(file: Uint8Array) {
  const view = new DataView(file.buffer);
  const found: { type: string; data: DataView }[] = [];
  for (let at = 8; at < file.length;) {
    const length = view.getUint32(at);
    const end = at + 8 + length;
    expect(view.getUint32(end)).toBe(crc32(file.subarray(at + 4, end)));
    found.push({
      type: new TextDecoder().decode(file.subarray(at + 4, at + 8)),
      data: new DataView(file.buffer, at + 8, length)
    });
    at = end + 4;
  }
  return found;
}

describe('the resolution of a PNG', () => {
  test('the checksum is CRC-32', () => {
    const bytes = new TextEncoder().encode('123456789');
    expect(crc32(bytes)).toBe(0xcbf43926);
  });

  test.each([
    [72, 2835],
    [300, 11811]
  ])('%i dpi is written after IHDR as %i pixels per metre', async (dpi, perMetre) => {
    const bytes = Uint8Array.from(atob(PIXEL), (c) => c.charCodeAt(0));
    const png = new Blob([bytes], { type: 'image/png' });
    const file = new Uint8Array(await withDpi(png, dpi).arrayBuffer());

    const found = chunks(file);
    expect(found.map((chunk) => chunk.type)).toEqual(['IHDR', 'pHYs', 'IDAT', 'IEND']);
    const { data } = found[1]!;
    expect([data.getUint32(0), data.getUint32(4), data.getUint8(8)]).toEqual([
      perMetre,
      perMetre,
      1
    ]);
  });
});
