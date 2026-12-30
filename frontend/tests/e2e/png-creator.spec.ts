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

/** Answers for the server: a mask that keeps the left half of whatever was sent. */
async function answerMask(page: Page) {
  const png = await page.evaluate(async () => {
    const canvas = new OffscreenCanvas(800, 600);
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, 800, 600);
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, 400, 600);
    const blob = await canvas.convertToBlob({ type: 'image/png' });
    return [...new Uint8Array(await blob.arrayBuffer())];
  });
  return { contentType: 'image/png', body: Buffer.from(png) };
}

test('the background is removed, comes back with undo, and is asked for once', async ({ page }) => {
  const mask = await answerMask(page);
  let requests = 0;
  await page.route('**/api/cutout/mask', (route) => {
    // The first one is turned away.
    if (++requests > 1) return route.fulfill(mask);
    return route.fulfill({
      status: 429,
      json: { error: { code: 'CUTOUT_BUSY', message: 'Background removal is busy.' } }
    });
  });
  await paste(page, 'image/png');
  const remove = page.getByRole('button', { name: 'Remove background' });
  await remove.click();
  await expect(page.getByRole('alert')).toContainText('Background removal is busy.');
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByText('Background removed')).toBeVisible();

  const points: [number, number][] = [
    [100, 300],
    [700, 300]
  ];
  const cut = await read(page, (await downloadPng(page)).bytes, points);
  expect(cut.alpha).toEqual([255, 0]);

  // Grown by the most there is, the edge is 10 px further right.
  const grow = page.getByRole('slider', { name: 'Shrink or grow' });
  await grow.press('End');
  const grown = await read(page, (await downloadPng(page)).bytes, [
    [409, 300],
    [410, 300]
  ]);
  expect(grown.alpha).toEqual([255, 0]);

  await page.getByRole('checkbox', { name: 'Before and after' }).check();
  const line = page.getByRole('slider', { name: 'Before and after' });
  await line.press('End');
  await expect(line).toHaveAttribute('aria-valuenow', '100');
  await page.getByRole('checkbox', { name: 'Before and after' }).uncheck();
  await expect(line).toBeHidden();

  // Held, X shows the picture as it was, without the line.
  await grow.blur();
  const canvases = page.getByRole('group', { name: 'Preview', exact: true }).locator('canvas');
  await expect(canvases).toHaveCount(1);
  await page.keyboard.down('x');
  await expect(canvases).toHaveCount(2);
  await expect(line).toBeHidden();
  await page.keyboard.up('x');
  await expect(canvases).toHaveCount(1);

  // One step for the edge, one for the background.
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  await expect(grow).toBeHidden();
  const back = await read(page, (await downloadPng(page)).bytes, points);
  expect(back.alpha).toEqual([255, 255]);

  await remove.click();
  await expect(grow).toBeVisible();
  expect(requests).toBe(2);
});

test('an answer that comes after cancel changes nothing, and no connection loses nothing', async ({
  page
}) => {
  const mask = await answerMask(page);
  let answer = () => {};
  await page.route('**/api/cutout/mask', async (route) => {
    await new Promise<void>((done) => (answer = done));
    await route.fulfill(mask).catch(() => {});
  });
  await paste(page, 'image/png');
  const remove = page.getByRole('button', { name: 'Remove background' });
  const sent = page.waitForRequest('**/api/cutout/mask');
  await remove.click();
  await sent;
  await page.getByRole('button', { name: 'Cancel' }).click();
  answer();
  await expect(remove).toBeVisible();
  await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled();

  await page.unroute('**/api/cutout/mask');
  await page.route('**/api/cutout/mask', (route) => route.abort());
  await remove.click();
  await expect(page.getByRole('alert')).toContainText('Cannot reach the server');
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
});

test('without a model on the server, the button is not offered', async ({ page }) => {
  await page.route('**/api/health', (route) =>
    route.fulfill({ json: { status: 'ok', cutoutAvailable: false } })
  );
  await paste(page, 'image/png');
  await expect(page.getByText('not available on this server')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Remove background' })).toBeHidden();
});

test('a small JPEG on white is sent, and a soft edge fades the cut', async ({ page }) => {
  const mask = await answerMask(page);
  await page.route('**/api/cutout/mask', (route) => route.fulfill(mask));
  // 3200 × 1200, see-through but for a red left half.
  await page.evaluate(async () => {
    const canvas = new OffscreenCanvas(3200, 1200);
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#ff0000';
    ctx.fillRect(0, 0, 1600, 1200);
    const data = new DataTransfer();
    const blob = await canvas.convertToBlob({ type: 'image/png' });
    data.items.add(new File([blob], 'image.png', { type: 'image/png' }));
    window.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, cancelable: true }));
  });
  const sending = page.waitForRequest('**/api/cutout/mask');
  await page.getByRole('button', { name: 'Remove background' }).click();
  const request = await sending;
  expect(request.headers()['content-type']).toBe('image/jpeg');
  const sent = await page.evaluate(
    async (bytes) => {
      const bitmap = await createImageBitmap(new Blob([new Uint8Array(bytes)]));
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(bitmap, 0, 0);
      const clear = [...ctx.getImageData(1200, 300, 1, 1).data];
      return { width: bitmap.width, height: bitmap.height, clear };
    },
    [...request.postDataBuffer()!]
  );
  expect(sent).toEqual({ width: 1600, height: 600, clear: [255, 255, 255, 255] });

  await page.getByRole('slider', { name: 'Soft edge' }).press('End');
  // The mask is cut at the middle, x = 1600: half gone there, whole well before it.
  const { alpha } = await read(page, (await downloadPng(page)).bytes, [
    [1500, 600],
    [1599, 600]
  ]);
  expect(alpha[0]).toBe(255);
  expect(alpha[1]).toBeGreaterThan(60);
  expect(alpha[1]).toBeLessThan(200);
});

test('a server that turns out to have no model takes the button away', async ({ page }) => {
  await page.route('**/api/cutout/mask', (route) =>
    route.fulfill({
      status: 503,
      json: { error: { code: 'CUTOUT_UNAVAILABLE', message: 'Not available.' } }
    })
  );
  await paste(page, 'image/png');
  await page.getByRole('button', { name: 'Remove background' }).click();
  await expect(page.getByText('not available on this server')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Remove background' })).toBeHidden();
});

test('an answer for an image that was replaced is dropped', async ({ page }) => {
  const mask = await answerMask(page);
  let answer = () => {};
  await page.route('**/api/cutout/mask', async (route) => {
    await new Promise<void>((done) => (answer = done));
    await route.fulfill(mask).catch(() => {});
  });
  await paste(page, 'image/png');
  const sent = page.waitForRequest('**/api/cutout/mask');
  await page.getByRole('button', { name: 'Remove background' }).click();
  await sent;
  const dropped = page.waitForEvent('requestfailed');
  await paste(page, 'image/png');
  await dropped;
  answer();
  await expect(page.getByRole('button', { name: 'Remove background' })).toBeVisible();
  await expect(page.getByRole('slider', { name: 'Soft edge' })).toBeHidden();
  await expect(page.getByRole('button', { name: 'Undo', exact: true }).first()).toBeDisabled();
});
