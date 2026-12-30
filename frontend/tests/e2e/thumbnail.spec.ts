// The picture of a design: made in the editor, sent to the server and shown on the dashboard.

import { expect, test, type Page } from '@playwright/test';
import { createDoc, createShape } from '../../src/lib/doc/create.ts';
import type { DesignDoc } from '../../src/lib/doc/types.ts';
import { openEditor } from './editor.ts';

/** A browser may take up to 5 s to call itself idle. */
const LATE = { timeout: 15_000 };

/** Transparent around one square in the middle. */
const doc = () =>
  createDoc({
    width: 1000,
    height: 500,
    background: { kind: 'none' },
    items: [createShape({ id: 'a', x: 500, y: 250 })]
  });

/** Answers the upload and the request for the picture, and keeps what was sent. */
async function thumbnails(page: Page, status = 204) {
  const sent: Buffer[] = [];
  await page.route('**/api/designs/one/thumbnail*', (route) => {
    if (route.request().method() === 'PUT') {
      sent.push(route.request().postDataBuffer()!);
      return route.fulfill({ status });
    }
    const png = sent.at(-1);
    return png
      ? route.fulfill({ contentType: 'image/png', body: png })
      : route.fulfill({ status: 404 });
  });
  return sent;
}

/** The dashboard lists the design as it was when the editor was opened. */
async function toDashboard(page: Page, design: DesignDoc) {
  await page.route('**/api/designs', (route) =>
    route.fulfill({
      json: {
        items: [
          {
            id: 'one',
            name: 'Square',
            width: design.width,
            height: design.height,
            shape: design.shape,
            revision: 2,
            hasThumbnail: false,
            createdAt: 0,
            updatedAt: 0
          }
        ],
        nextCursor: null
      }
    })
  );
  await page.getByRole('link', { name: 'Designs' }).click();
}

async function move(page: Page) {
  await page.keyboard.press('Control+a');
  await page.keyboard.press('ArrowRight');
}

test('a save sends a picture of 512 px, which the dashboard shows', async ({ page }) => {
  const design = doc();
  let saves = 0;
  await openEditor(page, 'Square', design, () => saves++);
  // After `openEditor`: the route that was added last answers.
  const sent = await thumbnails(page);
  await move(page);
  await expect.poll(() => sent.length, LATE).toBe(1);
  expect(saves).toBe(1);

  // Too soon for another picture, so leaving sends it.
  await move(page);
  await expect.poll(() => saves).toBe(2);
  expect(sent).toHaveLength(1);
  await toDashboard(page, design);
  await expect.poll(() => sent.length, LATE).toBe(2);
  const picture = page.locator('article img');
  await expect(picture).toHaveJSProperty('naturalWidth', 512);
  await expect(picture).toHaveJSProperty('naturalHeight', 256);
  // The corner stays see-through, over the checkerboard of the card.
  const corner = await picture.evaluate((image: HTMLImageElement) => {
    const canvas = new OffscreenCanvas(image.naturalWidth, image.naturalHeight);
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(image, 0, 0);
    return ctx.getImageData(0, 0, 1, 1).data[3];
  });
  expect(corner).toBe(0);
  await expect(page.locator('article svg.size-full')).toHaveCount(0);
});

test('a refused picture holds up neither saving nor leaving', async ({ page }) => {
  const design = doc();
  let saves = 0;
  await openEditor(page, 'Square', design, () => saves++);
  const sent = await thumbnails(page, 500);
  await move(page);
  await expect.poll(() => sent.length, LATE).toBe(1);
  await move(page);
  await expect.poll(() => saves).toBe(2);
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();

  await toDashboard(page, design);
  await expect(page.getByRole('link', { name: 'Square' })).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
});
