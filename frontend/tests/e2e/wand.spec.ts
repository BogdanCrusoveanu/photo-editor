// The wand in a real browser: clicks, the slider after them, the file that comes out, and large images.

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

/** Opens a black ring on white, with a light grey band at the bottom, and the wand. */
async function open(page: Page, side = 800, noise = false) {
  await page.evaluate(
    async ({ side, noise }) => {
      const canvas = new OffscreenCanvas(side, side);
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, side, side);
      ctx.fillStyle = '#ddd';
      ctx.fillRect(0, side * 0.9, side, side * 0.1);
      ctx.lineWidth = side * 0.1;
      ctx.beginPath();
      ctx.arc(side / 2, side / 2, side * 0.3, 0, 2 * Math.PI);
      ctx.stroke();
      if (noise) {
        // Like a photo: no two pixels beside each other are quite the same.
        const image = ctx.getImageData(0, 0, side, side);
        let seed = 7;
        for (let i = 0; i < image.data.length; i++) {
          if (i % 4 === 3) continue;
          seed = (seed * 48271) % 2147483647;
          image.data[i]! += (seed % 13) - 6;
        }
        ctx.putImageData(image, 0, 0);
      }
      const data = new DataTransfer();
      const blob = await canvas.convertToBlob({ type: 'image/png' });
      data.items.add(new File([blob], 'logo.png', { type: 'image/png' }));
      window.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, cancelable: true }));
    },
    { side, noise }
  );
  await expect(picture(page)).toBeVisible();
  await page.keyboard.press('w');
  await expect(tolerance(page)).toBeVisible();
}

const picture = (page: Page) => page.getByRole('img', { name: /^Your picture/ }).locator('canvas');
const undo = (page: Page) => page.getByRole('button', { name: 'Undo', exact: true });
const tolerance = (page: Page) => page.getByRole('slider', { name: 'Tolerance' });

const OUTSIDE = [0.05, 0.05] as const;
const INSIDE = [0.5, 0.5] as const;
const RING = [0.5, 0.2] as const;
const BAND = [0.5, 0.95] as const;

async function clickAt(page: Page, [x, y]: readonly [number, number]) {
  const box = (await picture(page).boundingBox())!;
  await page.mouse.click(box.x + x * box.width, box.y + y * box.height);
}

/** How opaque the picture is outside the ring, inside it, on it, and in the grey band. */
const alphas = (page: Page) =>
  picture(page).evaluate(
    (canvas: HTMLCanvasElement, points) =>
      points.map(
        ([x, y]) =>
          canvas.getContext('2d')!.getImageData(x * canvas.width, y * canvas.height, 1, 1).data[3]
      ),
    [OUTSIDE, INSIDE, RING, BAND]
  );

test('a click removes, Alt brings back, and the slider repeats the click in the same step', async ({
  page
}) => {
  await open(page);
  await clickAt(page, OUTSIDE);
  await expect.poll(() => alphas(page)).toEqual([0, 255, 255, 255]);
  await tolerance(page).focus();
  await page.keyboard.press('Shift+ArrowRight');
  await page.keyboard.press('Shift+ArrowRight');
  await expect.poll(() => alphas(page)).toEqual([0, 255, 255, 0]);
  await undo(page).click();
  await expect.poll(() => alphas(page)).toEqual([255, 255, 255, 255]);
  await expect(undo(page)).toBeDisabled();

  await page.getByRole('checkbox', { name: 'Connected area only' }).uncheck();
  await clickAt(page, OUTSIDE);
  await expect.poll(() => alphas(page)).toEqual([0, 0, 255, 0]);
  await page.getByRole('checkbox', { name: 'Connected area only' }).check();
  await page.keyboard.down('Alt');
  await expect(page.getByRole('button', { name: 'Restore', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true'
  );
  await clickAt(page, INSIDE);
  await page.keyboard.up('Alt');
  await expect.poll(() => alphas(page)).toEqual([0, 255, 255, 0]);
  await page.getByRole('button', { name: 'Restore', exact: true }).click();
  await clickAt(page, OUTSIDE);
  await expect.poll(() => alphas(page)).toEqual([255, 255, 255, 255]);
});

test('Alt counts as it was when the click began', async ({ page }) => {
  await open(page);
  await clickAt(page, OUTSIDE);
  await expect.poll(() => alphas(page)).toEqual([0, 255, 255, 255]);
  await page.keyboard.down('Alt');
  await page.mouse.down();
  await page.keyboard.up('Alt');
  await page.mouse.up();
  await expect.poll(() => alphas(page)).toEqual([255, 255, 255, 255]);
});

test('dragging moves the picture and removes nothing', async ({ page }) => {
  await open(page);
  const before = (await picture(page).boundingBox())!;
  await page.mouse.move(before.x + 50, before.y + 50);
  await page.mouse.down();
  await page.mouse.move(before.x + 90, before.y + 80, { steps: 4 });
  await page.mouse.up();
  const after = (await picture(page).boundingBox())!;
  expect([after.x - before.x, after.y - before.y]).not.toEqual([0, 0]);
  await expect(undo(page)).toBeDisabled();
});

test('a finger taps, and two fingers only zoom', async ({ page }) => {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await open(page);
  const touch = (type: 'touchStart' | 'touchEnd', points: { x: number; y: number; id: number }[]) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points });
  const box = (await picture(page).boundingBox())!;
  const a = { x: box.x + 20, y: box.y + 20, id: 1 };
  await touch('touchStart', [a]);
  await touch('touchStart', [a, { ...a, x: a.x + 100, id: 2 }]);
  await touch('touchEnd', []);
  await expect(undo(page)).toBeDisabled();
  await touch('touchStart', [a]);
  await touch('touchEnd', []);
  await expect.poll(() => alphas(page)).toEqual([0, 255, 255, 255]);
});

test('corners of different colours get a message', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'Remove white background' }).click();
  await expect(page.getByText('The corners have different colours')).toBeVisible();
  await expect(undo(page)).toBeDisabled();
});

test('a black logo on white has smooth edges, and no white on a dark background', async ({
  page
}) => {
  await page.evaluate(async () => {
    const canvas = new OffscreenCanvas(400, 300);
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, 400, 300);
    ctx.fillStyle = '#000';
    ctx.beginPath();
    ctx.arc(130, 150, 90, 0, 2 * Math.PI);
    ctx.fill();
    ctx.font = 'bold 120px sans-serif';
    ctx.fillText('Ag', 230, 190);
    const data = new DataTransfer();
    const blob = await canvas.convertToBlob({ type: 'image/png' });
    data.items.add(new File([blob], 'logo.png', { type: 'image/png' }));
    window.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, cancelable: true }));
  });
  await expect(picture(page)).toBeVisible();
  await page.keyboard.press('w');
  await page.getByRole('button', { name: 'Remove white background' }).click();
  await expect(undo(page)).toBeEnabled();
  // The holes of the letters are not connected to the corners.
  await page.getByRole('checkbox', { name: 'Connected area only' }).uncheck();
  await page.getByRole('button', { name: 'Remove white background' }).click();
  // All of the white is gone, also in the holes.
  await expect
    .poll(() =>
      picture(page).evaluate((canvas: HTMLCanvasElement) => {
        const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
        let white = 0;
        for (let i = 0; i < data.length; i += 4) if (data[i]! > 200 && data[i + 3]! > 200) white++;
        return white;
      })
    )
    .toBe(0);

  const waiting = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download PNG' }).click();
  const bytes = await readFile(await (await waiting).path());
  const result = await page.evaluate(
    async (bytes) => {
      const bitmap = await createImageBitmap(new Blob([new Uint8Array(bytes)]));
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(bitmap, 0, 0);
      const clear = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      const levels = new Set<number>();
      for (let i = 3; i < clear.length; i += 4) levels.add(clear[i]!);
      ctx.globalCompositeOperation = 'destination-over';
      ctx.fillStyle = '#101010';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      const dark = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      let lightest = 0;
      for (let i = 0; i < dark.length; i += 4) lightest = Math.max(lightest, dark[i]!);
      return { levels: levels.size, lightest };
    },
    [...bytes]
  );
  test.info().annotations.push({ type: 'edge', description: JSON.stringify(result) });
  expect(result.levels).toBeGreaterThan(20);
  expect(result.lightest).toBeLessThan(48);
});

for (const noise of [false, true]) {
  test(`a click on 4096 × 4096 ${noise ? 'noisy' : 'even'} pixels is quick`, async ({ page }) => {
    await open(page, 4096, noise);
    // After one click, the worker surely runs and has its copy of the image.
    await clickAt(page, OUTSIDE);
    await expect.poll(async () => (await alphas(page))[0]).toBe(0);
    await undo(page).click();
    await expect.poll(async () => (await alphas(page))[0]).toBe(255);
    const measured = await picture(page).evaluate(async (canvas: HTMLCanvasElement) => {
      const stage = document.querySelector('[aria-label="Preview"]')!;
      const box = canvas.getBoundingClientRect();
      const undo = document.querySelector<HTMLButtonElement>('button[aria-label="Undo"]')!;
      const at = {
        pointerId: 1,
        pointerType: 'mouse',
        bubbles: true,
        clientX: box.x + 0.05 * box.width,
        clientY: box.y + 0.05 * box.height
      };
      // Not a real pointer, so it cannot be captured.
      stage.setPointerCapture = () => {};
      const start = performance.now();
      stage.dispatchEvent(new PointerEvent('pointerdown', at));
      stage.dispatchEvent(new PointerEvent('pointerup', at));
      let longest = 0;
      let last = start;
      const channel = new MessageChannel();
      const turn = () =>
        new Promise((done) => {
          channel.port1.onmessage = done;
          channel.port2.postMessage(0);
        });
      const pixel = () =>
        canvas.getContext('2d')!.getImageData(canvas.width / 20, canvas.height / 20, 1, 1).data[3];
      while (last - start < 20_000) {
        await turn();
        const now = performance.now();
        longest = Math.max(longest, now - last);
        last = now;
        if (!undo.disabled && pixel() === 0) break;
      }
      return { total: Math.round(last - start), longest: Math.round(longest) };
    });
    test.info().annotations.push({ type: 'click', description: JSON.stringify(measured) });
    expect(measured.total).toBeLessThan(1000);
    expect(measured.longest).toBeLessThan(600);
  });
}
