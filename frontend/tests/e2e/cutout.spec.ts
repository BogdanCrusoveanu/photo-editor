// Removing the background of a photo in the editor, with real pixels. The test answers for the server.

import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { createDoc, createPhoto } from '../../src/lib/doc/create.ts';
import type { DesignDoc, PhotoItem } from '../../src/lib/doc/types.ts';
import { openEditor } from './editor.ts';

const WIDTH = 400;
const HEIGHT = 200;

/** A picture of one colour, or with its left half in another one. */
const picture = (page: Page, colour: string, left = colour): Promise<Buffer> =>
  page
    .evaluate(
      async ({ colour, left, width, height }) => {
        const canvas = new OffscreenCanvas(width, height);
        const ctx = canvas.getContext('2d')!;
        ctx.fillStyle = colour;
        ctx.fillRect(0, 0, width, height);
        ctx.fillStyle = left;
        ctx.fillRect(0, 0, width / 2, height);
        return [...new Uint8Array(await (await canvas.convertToBlob()).arrayBuffer())];
      },
      { colour, left, width: WIDTH, height: HEIGHT }
    )
    .then((bytes) => Buffer.from(bytes));

const pixelsOf = (page: Page, bytes: Buffer, points: [number, number][]) =>
  page.evaluate(
    async ({ bytes, points }) => {
      const bitmap = await createImageBitmap(new Blob([new Uint8Array(bytes)]));
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(bitmap, 0, 0);
      return points.map(([x, y]) => [...ctx.getImageData(x, y, 1, 1).data]);
    },
    { bytes: [...bytes], points }
  );

/** The colour in the middle of the left and the right half of the front photo, as on screen. */
async function onScreen(page: Page) {
  const canvas = page.locator('main canvas').first();
  const box = (await canvas.boundingBox())!;
  const shot = await page.screenshot();
  const { x, y, zoom } = await page.evaluate(() => {
    const text = [...document.querySelectorAll('button')].find((b) =>
      /^\d+\s*%$/.test(b.textContent!.trim())
    );
    return { x: 0, y: 0, zoom: Number.parseFloat(text!.textContent!) / 100 };
  });
  // The design is fitted into the middle of the canvas.
  const centre = { x: box.x + box.width / 2 + x, y: box.y + box.height / 2 + y };
  // Away from the ring and the bar.
  const points = [-120, 120].map(
    (dx) => [Math.round(centre.x + dx * zoom), Math.round(centre.y + 60 * zoom)] as [number, number]
  );
  return (await pixelsOf(page, shot, points)).map((pixel) => pixel.slice(0, 3));
}

const RED = [255, 0, 0];
const GREEN = [0, 255, 0];
const BLUE = [0, 0, 255];

/** A green circle photo, and a photo in front of it that is red on the left and blue on the right. */
async function open(page: Page, front: Partial<PhotoItem> = {}) {
  const content = { fit: 'cover', zoom: 1, panX: 0, panY: 0 } as const;
  const doc = createDoc({
    width: 600,
    height: 600,
    background: { kind: 'solid', color: '#ffffff' },
    items: [
      createPhoto({
        id: 'back',
        x: 300,
        y: 300,
        w: 500,
        h: 500,
        shape: { kind: 'ellipse' },
        content: { ...content, assetId: 'green' }
      }),
      createPhoto({
        id: 'front',
        name: 'Beach',
        x: 300,
        y: 300,
        w: WIDTH,
        h: HEIGHT,
        content: { ...content, assetId: 'beach' },
        ...front
      })
    ]
  });
  const saved: DesignDoc[] = [];
  await openEditor(page, 'Design', doc, (next) => saved.push(next));

  const asset = (id: string, more = {}) => ({
    id,
    kind: 'upload',
    name: id,
    mime: 'image/png',
    byteSize: 1,
    width: WIDTH,
    height: HEIGHT,
    sourceAssetId: null,
    createdAt: 0,
    ...more
  });
  const files: Record<string, Buffer> = {
    green: await picture(page, '#00ff00'),
    beach: await picture(page, '#0000ff', '#ff0000')
  };
  const assets: Record<string, object> = {
    green: asset('green'),
    beach: asset('beach', { name: 'Beach' })
  };
  /** Keeps the left half. */
  const mask = await picture(page, '#000000', '#ffffff');
  const asked = { masks: 0, uploads: [] as string[] };
  let release: (() => void) | null = null;
  const hold = () => {
    const waiting = new Promise<void>((resolve) => (release = resolve));
    held = waiting;
    return () => release!();
  };
  let held: Promise<void> = Promise.resolve();

  await page.route('**/api/cutout/mask', async (route) => {
    asked.masks++;
    await held;
    await route.fulfill({ body: mask, contentType: 'image/png' });
  });
  await page.route(/\/api\/assets(\/|$)/, async (route) => {
    const request = route.request();
    const [id, part] = new URL(request.url()).pathname.split('/').slice(3);
    if (request.method() === 'POST') {
      const body = request.postDataBuffer()!;
      const text = body.toString('latin1');
      const field = (name: string) =>
        new RegExp(`name="${name}"\\r\\n\\r\\n([^\\r]*)`).exec(text)?.[1] ?? null;
      const start = body.indexOf('\r\n\r\n', body.indexOf('name="file"')) + 4;
      const made = `cut${asked.uploads.length + 1}`;
      files[made] = body.subarray(start, body.indexOf('\r\n--', start));
      asked.uploads.push(field('name')!);
      assets[made] = asset(made, {
        kind: field('kind'),
        name: field('name'),
        sourceAssetId: field('sourceAssetId')
      });
      return route.fulfill({ status: 201, json: assets[made] });
    }
    if (part === 'file') return route.fulfill({ body: files[id!], contentType: 'image/png' });
    return route.fulfill({ json: assets[id!] });
  });
  // The PNG creator reads the design again, and has to get what was saved.
  await page.route('**/api/designs/one', async (route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    const design = {
      id: 'one',
      name: 'Design',
      width: 600,
      height: 600,
      shape: doc.shape,
      revision: 1 + saved.length,
      hasThumbnail: false,
      createdAt: 0,
      updatedAt: 0,
      doc: saved.at(-1) ?? doc
    };
    return route.fulfill({ json: design });
  });
  // The photos failed to load before the test knew them.
  await page.reload();
  await expect(page.getByRole('button', { name: 'Export', exact: true })).toBeVisible();
  await expect.poll(() => onScreen(page)).toEqual([RED, BLUE]);
  return { doc, saved, asked, assets, files, hold };
}

async function select(page: Page) {
  const box = (await page.locator('main canvas').first().boundingBox())!;
  await page.mouse.click(box.x + box.width / 2 - 30, box.y + box.height / 2 + 20);
  await expect(page.getByRole('toolbar', { name: 'Selection' })).toBeVisible();
}

const inBar = (page: Page, name: string) =>
  page.getByRole('toolbar', { name: 'Selection' }).getByRole('button', { name });

test('a cutout shows the circle behind it, on screen and in the export', async ({ page }) => {
  const { doc, saved, asked, assets, hold } = await open(page);
  await select(page);
  const release = hold();
  await inBar(page, 'Remove background').click();
  await expect(page.getByRole('progressbar', { name: /Removing the background/ })).toBeAttached();
  await expect(inBar(page, 'Remove background')).toBeDisabled();
  release();

  await expect(page.getByText('Background removed')).toBeVisible();
  await expect.poll(() => onScreen(page)).toEqual([RED, GREEN]);
  expect(asked).toEqual({ masks: 1, uploads: ['Beach cutout'] });
  expect(assets.cut1).toMatchObject({ kind: 'cutout', sourceAssetId: 'beach' });

  await page.getByRole('button', { name: 'Export', exact: true }).click();
  const waiting = page.waitForEvent('download');
  await page.getByRole('dialog').getByRole('button', { name: 'Download' }).click();
  const file = await readFile(await (await waiting).path());
  const exported = await pixelsOf(page, file, [
    [180, 360],
    [420, 360],
    [2, 2]
  ]);
  expect(exported.map((pixel) => pixel.slice(0, 3))).toEqual([RED, GREEN, [255, 255, 255]]);
  await page.keyboard.press('Escape');

  await page.keyboard.press('Control+z');
  await expect.poll(() => onScreen(page)).toEqual([RED, BLUE]);
  await page.keyboard.press('Control+Shift+z');
  await expect.poll(() => onScreen(page)).toEqual([RED, GREEN]);

  await inBar(page, 'Restore background').click();
  await expect.poll(() => onScreen(page)).toEqual([RED, BLUE]);
  await inBar(page, 'Remove background').click();
  await expect.poll(() => onScreen(page)).toEqual([RED, GREEN]);
  expect(asked).toEqual({ masks: 1, uploads: ['Beach cutout'] });

  await page.keyboard.press('Control+s');
  const front = doc.items[1] as PhotoItem;
  await expect
    .poll(() => saved.at(-1)?.items[1])
    .toEqual({ ...front, content: { ...front.content, assetId: 'cut1' } });
});

test('editing a cutout brings parts back and keeps the photo in place', async ({ page }) => {
  const content = { assetId: 'beach', fit: 'cover', zoom: 1.5, panX: 0.2, panY: -0.4 } as const;
  const { doc, saved, asked, assets, files } = await open(page, { lock: 'position', content });
  await select(page);
  await inBar(page, 'Remove background').click();
  await expect(page.getByText('Background removed')).toBeVisible();

  await page.getByRole('button', { name: 'Edit cutout' }).click();
  await expect(page).toHaveURL(/\/png\?design=one&item=front$/);
  await expect(page.getByRole('textbox', { name: 'Name' })).toHaveValue('Beach cutout');
  await expect(page.getByRole('button', { name: 'Crop', exact: true })).toHaveCount(0);
  await expect(page.getByRole('status').filter({ hasText: '400 × 200 px' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Undo' })).toBeDisabled();

  // A click with a large brush on the part that was removed.
  await page.getByRole('button', { name: 'Brush', exact: true }).click();
  await page.keyboard.press('r');
  for (let i = 0; i < 6; i++) await page.keyboard.press(']');
  const canvas = page.locator('main canvas').first();
  const box = (await canvas.boundingBox())!;
  await page.mouse.click(box.x + box.width * 0.75, box.y + box.height / 2);
  await expect(page.getByRole('button', { name: 'Undo' })).toBeEnabled();
  await page.getByRole('button', { name: 'Apply' }).click();

  await expect(page).toHaveURL(/\/design\/one$/);
  await expect(page.getByRole('button', { name: 'Undo' }).first()).toBeEnabled();
  await page.keyboard.press('Control+s');
  const front = doc.items[1] as PhotoItem;
  await expect
    .poll(() => saved.at(-1)?.items[1])
    .toEqual({ ...front, content: { ...content, assetId: 'cut2' } });
  expect(asked).toEqual({ masks: 1, uploads: ['Beach cutout', 'Beach cutout'] });
  expect(assets.cut2).toMatchObject({ kind: 'cutout', sourceAssetId: 'beach' });
  const result = await pixelsOf(page, files.cut2!, [
    [100, 100],
    [300, 100],
    [395, 5]
  ]);
  expect(result).toEqual([[...RED, 255], [...BLUE, 255], expect.arrayContaining([0])]);
  expect(result[2]![3]).toBe(0);
});

test('cancel goes back without a change', async ({ page }) => {
  const { asked, saved } = await open(page);
  await select(page);
  await page.getByRole('button', { name: 'Edit cutout' }).click();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page).toHaveURL(/\/design\/one$/);
  await expect.poll(() => onScreen(page)).toEqual([RED, BLUE]);
  expect(asked.uploads).toEqual([]);
  expect(saved).toEqual([]);
});

test('leaving while a cutout is being applied changes nothing', async ({ page }) => {
  const { saved } = await open(page);
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  let sent = false;
  await page.route(/\/api\/assets$/, async (route) => {
    sent = true;
    await held;
    await route.fallback().catch(() => {});
  });
  await select(page);
  await page.getByRole('button', { name: 'Edit cutout' }).click();
  await page.getByRole('button', { name: 'Brush', exact: true }).click();
  const box = (await page.locator('main canvas').first().boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.getByRole('button', { name: 'Apply' }).click();
  await expect.poll(() => sent).toBe(true);
  await page.getByRole('link', { name: 'Designs' }).click();
  await expect(page).toHaveURL(/:\d+\/$/);
  release();
  // Long enough for the answer to pull the user back, if it did.
  await page.waitForTimeout(500);
  await expect(page).toHaveURL(/:\d+\/$/);
  await page.goBack();
  await page.waitForURL(/\/png\?/);
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page).toHaveURL(/\/design\/one$/);
  await expect.poll(() => onScreen(page)).toEqual([RED, BLUE]);
  expect(saved).toEqual([]);
});

test('a new name alone goes to the cutout that is there', async ({ page }) => {
  const { asked } = await open(page);
  const renamed: unknown[] = [];
  await page.route('**/api/assets/cut1', (route) => {
    if (route.request().method() !== 'PATCH') return route.fallback();
    renamed.push(route.request().postDataJSON());
    return route.fulfill({ json: {} });
  });
  await select(page);
  await inBar(page, 'Remove background').click();
  await expect(page.getByText('Background removed')).toBeVisible();
  await page.getByRole('button', { name: 'Edit cutout' }).click();
  await page.getByRole('textbox', { name: 'Name' }).fill('Sunny');
  await page.getByRole('button', { name: 'Apply' }).click();
  await expect(page).toHaveURL(/\/design\/one$/);
  expect(renamed).toEqual([{ name: 'Sunny' }]);
  expect(asked.uploads).toEqual(['Beach cutout']);
});
