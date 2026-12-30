// The PNG creator in a real browser: paste, tools, and the downloaded file. The test answers for the
// server.

import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.route(
    (url) => url.pathname.startsWith('/api/'),
    (route) => route.fulfill({ json: { id: 'me', email: 'me@example.com', displayName: 'Me' } })
  );
  await page.goto('/png');
  await expect(page.getByRole('button', { name: 'Choose a file' })).toBeVisible();
});

/** Pastes a 800 × 600 picture, filled by `draw`, as the given type. Returns its bytes. */
async function paste(page: Page, type: string, half = false): Promise<number[]> {
  return page.evaluate(
    async ({ type, half }) => {
      const canvas = new OffscreenCanvas(800, 600);
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = half ? 'rgba(255, 0, 0, 0.5)' : '#ff0000';
      ctx.fillRect(0, 0, half ? 400 : 800, 600);
      const blob = await canvas.convertToBlob({ type });
      const data = new DataTransfer();
      data.items.add(new File([blob], 'image.' + type.split('/')[1], { type }));
      window.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, cancelable: true }));
      return [...new Uint8Array(await blob.arrayBuffer())];
    },
    { type, half }
  );
}

async function downloadPng(page: Page) {
  const waiting = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download PNG' }).click();
  const download = await waiting;
  return { name: download.suggestedFilename(), bytes: await readFile(await download.path()) };
}

/** The size of the file and the alpha at some points of it. */
async function read(page: Page, bytes: Buffer, points: [number, number][]) {
  return page.evaluate(
    async ({ bytes, points }) => {
      const bitmap = await createImageBitmap(new Blob([new Uint8Array(bytes)]));
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(bitmap, 0, 0);
      return {
        width: bitmap.width,
        height: bitmap.height,
        alpha: points.map(([x, y]) => ctx.getImageData(x, y, 1, 1).data[3])
      };
    },
    { bytes: [...bytes], points }
  );
}

test('a pasted JPEG becomes a round PNG of 512 px', async ({ page }) => {
  await paste(page, 'image/jpeg');
  await page.getByRole('button', { name: 'Shape', exact: true }).click();
  await page.getByRole('button', { name: 'Circle' }).click();
  await page.getByRole('button', { name: 'Size', exact: true }).click();
  const width = page.getByRole('spinbutton', { name: 'Width' });
  await width.fill('512');
  await width.press('Enter');
  await expect(page.getByRole('spinbutton', { name: 'Height' })).toHaveValue('512 px');
  await expect(page.getByRole('status').filter({ hasText: '512 × 512 px' })).toBeVisible();

  const { name, bytes } = await downloadPng(page);
  expect(name).toMatch(/^PNG \d{4}-\d\d-\d\d \d\d\.\d\d\.png$/);
  const result = await read(page, bytes, [
    [0, 0],
    [511, 0],
    [0, 511],
    [511, 511],
    [256, 256]
  ]);
  expect(result).toEqual({ width: 512, height: 512, alpha: [0, 0, 0, 0, 255] });
});

test('a see-through PNG goes through unchanged', async ({ page }) => {
  const pasted = await paste(page, 'image/png', true);
  await page.getByRole('textbox', { name: 'Name' }).fill('a/b: c?');
  const { name, bytes } = await downloadPng(page);
  expect(name).toBe('ab c.png');
  expect([...bytes]).toEqual(pasted);
});

test('the crop box is dragged and undone, and an empty image gets a message', async ({ page }) => {
  await paste(page, 'image/png', true);
  const status = page.getByRole('status').filter({ hasText: ' px' });
  await page.getByRole('checkbox', { name: 'Trim empty edges' }).check();
  await expect(status).toHaveText('400 × 600 px');

  await page.getByRole('button', { name: 'Crop', exact: true }).click();
  await expect(status).toHaveText('800 × 600 px');
  const handle = page.locator('[data-handle="-1,0"]');
  const box = (await handle.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  // Past the middle, where only clear pixels are left.
  await page.mouse.move(box.x + 2000, box.y + box.height / 2, { steps: 5 });
  await page.mouse.up();
  await page.getByRole('button', { name: 'Crop', exact: true }).click();
  await expect(page.getByText('every pixel is transparent')).toBeVisible();
  await page.getByRole('button', { name: 'Download PNG' }).click();
  await expect(page.getByText('There is nothing to save')).toBeVisible();

  await page.keyboard.press('Control+z');
  await expect(status).toHaveText('400 × 600 px');
});

test('a placed shape has number fields, and a chosen zoom outlasts a resize', async ({ page }) => {
  await paste(page, 'image/png');
  await page.getByRole('button', { name: 'Shape', exact: true }).click();
  await page.getByRole('button', { name: 'Circle' }).click();
  await page.getByRole('checkbox', { name: 'Place by hand' }).check();
  const width = page.getByRole('spinbutton', { name: 'Width' });
  await width.fill('100');
  await width.press('Enter');
  await expect(page.getByRole('spinbutton', { name: 'Height' })).toHaveValue('100 px');
  const left = page.getByRole('spinbutton', { name: 'Left' });
  await left.fill('0');
  await left.press('Enter');
  await expect(page.locator('[aria-label="Shape"].box')).toBeVisible();

  const zoom = page.getByRole('button', { name: /^\d+%$/ });
  await zoom.click();
  await expect(zoom).toHaveText('100%');
  await page.setViewportSize({ width: 900, height: 600 });
  await page.waitForTimeout(200);
  await expect(zoom).toHaveText('100%');
});
