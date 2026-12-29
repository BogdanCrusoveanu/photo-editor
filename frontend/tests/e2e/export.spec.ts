// Exported files, pixel by pixel. Each test builds a design in a blank page and exports it there.

import { expect, test, type Page } from '@playwright/test';
import type { DesignDoc } from '../../src/lib/doc/types.ts';
import type { ExportOptions } from '../../src/lib/editor/export/image.ts';

/** A photo of 40 by 20: red on the left, blue on the right. */
const PHOTO = `<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20">
  <rect width="20" height="20" fill="#ff0000"/><rect x="20" width="20" height="20" fill="#0000ff"/></svg>`;

test.beforeEach(async ({ page }) => {
  await page.route('**/e2e-blank', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>blank</title>' })
  );
  await page.route('**/api/assets/*/file', (route) =>
    route.request().url().includes('gone')
      ? route.fulfill({ status: 404 })
      : route.fulfill({ contentType: 'image/svg+xml', body: PHOTO })
  );
  await page.goto('/e2e-blank');
});

type Pixel = [number, number, number, number];
type Result = { width: number; height: number; pixels: Pixel[]; bytes: number[] };
type Point = [number, number];

/**
 * Exports the design that `build` makes from the functions of `create.ts`, and reads the pixels at
 * `points` out of the file, as another program would.
 */
async function exported(
  page: Page,
  build: string,
  options: Partial<ExportOptions> = {},
  points: Point[] = []
): Promise<Result> {
  return page.evaluate(
    async ({ build, options, points }) => {
      const load = (path: string) => import(/* @vite-ignore */ path);
      const create = await load('/src/lib/doc/create.ts');
      const { exportImage } = await load('/src/lib/editor/export/image.ts');
      const doc = new Function('create', `return (${build})`)(create) as DesignDoc;
      const blob: Blob = await exportImage(doc, { format: 'png', scale: 1, ...options });
      const bitmap = await createImageBitmap(blob);
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(bitmap, 0, 0);
      return {
        width: bitmap.width,
        height: bitmap.height,
        pixels: points.map(([x, y]) => [...ctx.getImageData(x, y, 1, 1).data] as Pixel),
        bytes: [...new Uint8Array(await blob.arrayBuffer())]
      };
    },
    { build, options, points }
  );
}

const corners = (width: number, height: number): Point[] => [
  [0, 0],
  [width - 1, 0],
  [0, height - 1],
  [width - 1, height - 1]
];

const CIRCLE = `create.createDoc({
  width: 400, height: 400, shape: { kind: 'ellipse' },
  background: { kind: 'solid', color: '#00ff00' }
})`;

test('a circle design has transparent corners and an opaque middle', async ({ page }) => {
  const { pixels } = await exported(page, CIRCLE, {}, [...corners(400, 400), [200, 200]]);
  expect(pixels.map(([, , , alpha]) => alpha)).toEqual([0, 0, 0, 0, 255]);
});

test('the file has the size that was asked for, also for odd sizes', async ({ page }) => {
  const odd = `create.createDoc({ width: 1081, height: 767 })`;
  for (const [scale, width, height] of [
    [1, 1081, 767],
    [2, 2162, 1534],
    [750 / 1081, 750, 532]
  ] as const) {
    const result = await exported(page, odd, { scale }, corners(width, height));
    expect([result.width, result.height]).toEqual([width, height]);
    // Filled to the last pixel, with no thin edge left over.
    expect(result.pixels.map(([, , , alpha]) => alpha)).toEqual([255, 255, 255, 255]);
  }
});

test('the PNG carries the resolution of the design', async ({ page }) => {
  const { bytes } = await exported(page, `create.createDoc({ dpi: 300 })`);
  const file = Buffer.from(bytes);
  expect(file.toString('latin1', 37, 41)).toBe('pHYs');
  expect([file.readUInt32BE(41), file.readUInt32BE(45), file[49]]).toEqual([11811, 11811, 1]);
});

test('hidden items and the checkerboard are not in the file', async ({ page }) => {
  const doc = `create.createDoc({
    width: 100, height: 100, background: { kind: 'none' },
    items: [create.createShape({ x: 50, y: 50, w: 100, h: 100, visible: false })]
  })`;
  const { pixels } = await exported(page, doc, {}, [
    [0, 0],
    [50, 50]
  ]);
  expect(pixels.map(([, , , alpha]) => alpha)).toEqual([0, 0]);
});

test('JPEG puts white behind what is transparent, WebP stays transparent', async ({ page }) => {
  const points: Point[] = [[0, 0]];
  const jpeg = await exported(page, CIRCLE, { format: 'jpeg' }, points);
  expect(jpeg.pixels[0]).toEqual([255, 255, 255, 255]);
  const webp = await exported(page, CIRCLE, { format: 'webp' }, points);
  expect(webp.pixels[0]![3]).toBe(0);
});

test.describe('shape items export as they show', () => {
  const inDesign = (item: string) => `create.createDoc({
    width: 200, height: 200, background: { kind: 'none' },
    items: [create.createShape({ x: 100, y: 100, w: 100, h: 100, ${item} })]
  })`;
  const red = `fill: { kind: 'solid', color: '#ff0000' }`;

  test('fill and stroke', async ({ page }) => {
    const item = `${red}, stroke: { width: 10, color: '#0000ff' }`;
    const { pixels } = await exported(page, inDesign(item), {}, [
      [100, 100],
      [55, 100],
      [45, 100]
    ]);
    expect(pixels[0]).toEqual([255, 0, 0, 255]);
    expect(pixels[1]).toEqual([0, 0, 255, 255]);
    expect(pixels[2]![3]).toBe(0);
  });

  test('gradient, and flipped', async ({ page }) => {
    const gradient = `fill: { kind: 'linear', angle: 90, from: '#ff0000', to: '#0000ff' }`;
    for (const [flip, left] of [
      ['', 'red'],
      [', flipX: true', 'blue']
    ] as const) {
      const { pixels } = await exported(page, inDesign(gradient + flip), {}, [[52, 100]]);
      const [r, , b] = pixels[0]!;
      expect(r > b ? 'red' : 'blue').toBe(left);
    }
  });

  test('rotated', async ({ page }) => {
    const { pixels } = await exported(page, inDesign(`${red}, rotation: 45`), {}, [
      [55, 55],
      [35, 100]
    ]);
    // The corner of the square has gone, and a new one is where nothing was.
    expect(pixels.map(([, , , alpha]) => alpha)).toEqual([0, 255]);
  });

  test('see-through, with a shadow that grows with the export', async ({ page }) => {
    const item = `${red}, opacity: 0.5, shadow: { x: 30, y: 0, blur: 0, color: '#000000' }`;
    const { pixels } = await exported(page, inDesign(item), { scale: 2 }, [
      [200, 200],
      [340, 200]
    ]);
    expect(pixels[0]![0]).toBeGreaterThan(250);
    expect(pixels[0]![3]).toBeCloseTo(128, -1);
    expect(pixels[1]![0]).toBe(0);
    expect(pixels[1]![3]).toBeCloseTo(128, -1);
  });
});

const framed = (assetId: string, adjust = '') => `create.createDoc({
  width: 40, height: 20,
  items: [create.createPhoto({
    name: 'Holiday', x: 20, y: 10, w: 40, h: 20, ${adjust}
    content: { assetId: '${assetId}', fit: 'cover', zoom: 1, panX: 0, panY: 0 }
  })]
})`;

test('photos are in the file, adjusted as they show', async ({ page }) => {
  const plain = await exported(page, framed('a'), {}, [
    [5, 10],
    [35, 10]
  ]);
  expect(plain.pixels).toEqual([
    [255, 0, 0, 255],
    [0, 0, 255, 255]
  ]);
  const grey = `adjust: { brightness: 0, contrast: 0, saturation: -100, warmth: 0 },`;
  const { pixels } = await exported(page, framed('a', grey), {}, [[5, 10]]);
  const [r, g, b] = pixels[0]!;
  expect([g, b]).toEqual([r, r]);
});

test('a photo that does not load stops the export and is named', async ({ page }) => {
  await expect(exported(page, framed('gone'))).rejects.toThrow('“Holiday” could not be loaded');
});

test('a text is exported in its own font, thickness and outline on a fresh page', async ({
  page
}) => {
  const text = (weight: number, family: string) => `create.createDoc({
    width: 600, height: 200,
    items: [create.createText({
      text: 'Summer', x: 300, y: 100, w: 600, h: 120, size: 100, weight: ${weight},
      font: { source: 'builtin', family: '${family}' }, stroke: { width: 4, color: '#ff0000' }
    })]
  })`;
  // How many pixels are ink, and how many are outline.
  const count = async (build: string) => {
    const { bytes } = await exported(page, build);
    return page.evaluate(async (bytes) => {
      const bitmap = await createImageBitmap(new Blob([new Uint8Array(bytes)]));
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(bitmap, 0, 0);
      const { data } = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
      let black = 0;
      let red = 0;
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 1]! > 100) continue;
        if (data[i]! > 150) red++;
        else black++;
      }
      return { black, red };
    }, bytes);
  };

  // The first export of the page, so nothing has loaded the font before.
  const bold = await count(text(700, 'Caveat'));
  expect(await page.evaluate(() => document.fonts.check('700 16px "Caveat Variable"'))).toBe(true);
  expect(await count(text(700, 'Caveat'))).toEqual(bold);
  expect(bold.red).toBeGreaterThan(500);
  expect((await count(text(400, 'Caveat'))).black).toBeLessThan(bold.black * 0.9);
  expect(await count(text(700, 'Inter'))).not.toEqual(bold);
});

test('a text in a font of the user is exported in it on a fresh page', async ({ page }) => {
  const file = 'node_modules/@fontsource-variable/caveat/files/caveat-latin-wght-normal.woff2';
  const font = { id: 'f1', family: 'Mine', weightMin: 400, weightMax: 700, italic: false };
  await page.route('**/api/fonts', (route) => route.fulfill({ json: { items: [font] } }));
  await page.route('**/api/fonts/f1/file', (route) =>
    route.fulfill({ contentType: 'font/woff2', path: file })
  );
  const text = (source: string, family: string) => `create.createDoc({
    width: 600, height: 200,
    items: [create.createText({
      text: 'Summer', x: 300, y: 100, w: 600, h: 120, size: 100,
      font: { source: '${source}', family: '${family}' }
    })]
  })`;
  const own = await exported(page, text('own', 'Mine'));
  // The same file under the name of the built-in font, and another font.
  expect(own.bytes).toEqual((await exported(page, text('builtin', 'Caveat'))).bytes);
  expect(own.bytes).not.toEqual((await exported(page, text('builtin', 'Inter'))).bytes);
});

test('adjustments that cannot be applied are not blamed on the connection', async ({ page }) => {
  await page.evaluate(() => {
    window.Worker = class {
      onerror: (() => void) | null = null;
      postMessage() {
        setTimeout(() => this.onerror?.());
      }
      terminate() {}
    } as unknown as typeof Worker;
  });
  const grey = `adjust: { brightness: 0, contrast: 0, saturation: -100, warmth: 0 },`;
  await expect(exported(page, framed('a', grey))).rejects.toThrow(
    'adjustments of the photo “Holiday” could not be applied'
  );
});
