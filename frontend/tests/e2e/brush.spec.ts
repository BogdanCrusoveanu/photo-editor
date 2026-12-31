// The erase and restore brush in a real browser, with mouse, pen and fingers.

import { expect, test, type CDPSession, type Locator, type Page } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.route(
    (url) => url.pathname.startsWith('/api/'),
    (route) => route.fulfill({ json: { id: 'me', email: 'me@example.com', displayName: 'Me' } })
  );
  await page.goto('/png');
  await expect(page.getByRole('button', { name: 'Choose a file' })).toBeVisible();
});

/** Opens a blue picture and the brush. */
async function open(page: Page, width = 800, height = 600) {
  await page.evaluate(
    async ([width, height]) => {
      const canvas = new OffscreenCanvas(width!, height!);
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = '#0000ff';
      ctx.fillRect(0, 0, width!, height!);
      const data = new DataTransfer();
      const blob = await canvas.convertToBlob({ type: 'image/png' });
      data.items.add(new File([blob], 'image.png', { type: 'image/png' }));
      window.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, cancelable: true }));
    },
    [width, height]
  );
  await expect(picture(page)).toBeVisible();
  await page.keyboard.press('b');
  await expect(page.getByRole('button', { name: 'Erase', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true'
  );
}

const picture = (page: Page) => page.getByRole('img', { name: /^Your picture/ }).locator('canvas');
const undo = (page: Page) => page.getByRole('button', { name: 'Undo', exact: true });

/** Where a part of the picture (0 to 1) is on the page. */
async function on(canvas: Locator, x: number, y: number) {
  const box = (await canvas.boundingBox())!;
  return { x: box.x + x * box.width, y: box.y + y * box.height };
}

/** The pixels at these parts of the picture, as it is drawn. */
async function pixels(page: Page, points: [number, number][]) {
  // What was painted is drawn with the next frame.
  await page.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
  );
  return picture(page).evaluate(
    (canvas: HTMLCanvasElement, points) =>
      points.map(([x, y]) => [
        ...canvas
          .getContext('2d')!
          .getImageData(Math.floor(x! * canvas.width), Math.floor(y! * canvas.height), 1, 1).data
      ]),
    points
  );
}
const alphas = async (page: Page, points: [number, number][]) =>
  (await pixels(page, points)).map((pixel) => pixel[3]);

const POINTS: [number, number][] = [
  [0.2, 0.5],
  [0.5, 0.5],
  [0.8, 0.5],
  [0.5, 0.2]
];

async function stroke(page: Page, from: [number, number], to: [number, number]) {
  const a = await on(picture(page), ...from);
  const b = await on(picture(page), ...to);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y);
  await page.mouse.up();
}

test('the mouse erases, Alt restores, and each stroke is one step', async ({ page }) => {
  await open(page);
  await stroke(page, [0.2, 0.5], [0.8, 0.5]);
  expect(await alphas(page, POINTS)).toEqual([0, 0, 0, 255]);

  await page.keyboard.down('Alt');
  await expect(page.getByRole('button', { name: 'Restore', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true'
  );
  await stroke(page, [0.5, 0.4], [0.5, 0.6]);
  await page.keyboard.up('Alt');
  await expect(page.getByRole('button', { name: 'Erase', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true'
  );
  expect((await pixels(page, POINTS))[1]).toEqual([0, 0, 255, 255]);

  await page.getByRole('checkbox', { name: 'Show removed parts' }).check();
  const [removed, kept] = await pixels(page, POINTS);
  expect(removed).toEqual([102, 0, 153, 255]);
  expect(kept).toEqual([0, 0, 255, 255]);
  await page.getByRole('checkbox', { name: 'Show removed parts' }).uncheck();

  await undo(page).click();
  expect(await alphas(page, POINTS)).toEqual([0, 0, 0, 255]);
  await undo(page).click();
  expect(await alphas(page, POINTS)).toEqual([255, 255, 255, 255]);
  await expect(undo(page)).toBeDisabled();
});

test('the circle has the size of the brush at every zoom, and Escape drops a stroke', async ({
  page
}) => {
  await open(page);
  const middle = await on(picture(page), 0.5, 0.5);
  await page.mouse.move(middle.x, middle.y);
  const circle = page.locator('.brush');
  const matches = async () => {
    const zoom = (await picture(page).boundingBox())!.width / 800;
    const size = Number.parseInt(
      (await page.getByRole('slider', { name: 'Brush size' }).getAttribute('aria-valuetext'))!
    );
    expect((await circle.boundingBox())!.width).toBeCloseTo(size * zoom, 0);
    return size;
  };
  const size = await matches();
  await page.keyboard.press('BracketRight');
  expect(await matches()).toBeGreaterThan(size);
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -100);
  await page.keyboard.up('Control');
  await matches();

  await page.mouse.down();
  await page.mouse.move(middle.x + 100, middle.y);
  await expect(undo(page)).toBeEnabled();
  await page.keyboard.press('Escape');
  await expect(undo(page)).toBeDisabled();
  // The button is still down, which moves nothing.
  const still = await picture(page).boundingBox();
  await page.mouse.move(middle.x + 150, middle.y);
  expect(await picture(page).boundingBox()).toEqual(still);
  await page.mouse.up();
  await expect(undo(page)).toBeDisabled();
});

test('Alt is left alone with Ctrl and in a field, and painting leaves the field', async ({
  page
}) => {
  await open(page);
  const erase = page.getByRole('button', { name: 'Erase', exact: true });
  await page.keyboard.down('Control');
  await page.keyboard.down('Alt');
  await expect(erase).toHaveAttribute('aria-pressed', 'true');
  await stroke(page, [0.2, 0.5], [0.8, 0.5]);
  expect(await alphas(page, POINTS)).toEqual([0, 0, 0, 255]);
  await page.keyboard.up('Alt');
  await page.keyboard.up('Control');

  const name = page.getByRole('textbox', { name: 'Name' });
  await name.focus();
  await page.keyboard.down('Alt');
  await expect(erase).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.up('Alt');
  // Or the keys of the brush would be typed into it.
  await stroke(page, [0.5, 0.2], [0.5, 0.3]);
  await expect(name).not.toBeFocused();
});

test('the keys work where the letters are not Latin', async ({ page }) => {
  await open(page);
  const press = (key: string, code: string) =>
    page.evaluate((init) => document.body.dispatchEvent(new KeyboardEvent('keydown', init)), {
      key,
      code,
      bubbles: true,
      cancelable: true
    });
  await press('к', 'KeyR');
  await expect(page.getByRole('button', { name: 'Restore', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true'
  );
  await press('и', 'KeyB');
  await expect(page.getByRole('button', { name: 'Erase', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true'
  );
});

test('all can be erased and brought back', async ({ page }) => {
  await open(page, 60, 40);
  await page.getByRole('slider', { name: 'Brush size' }).press('End');
  await stroke(page, [0.4, 0.5], [0.6, 0.5]);
  expect(await alphas(page, POINTS)).toEqual([0, 0, 0, 0]);
  await page.locator('body').press('r');
  await stroke(page, [0.4, 0.5], [0.6, 0.5]);
  expect(await alphas(page, POINTS)).toEqual([255, 255, 255, 255]);
});

type Finger = { x: number; y: number; id: number };
const touch = (cdp: CDPSession, type: string, touchPoints: Finger[]) =>
  cdp.send('Input.dispatchTouchEvent', {
    type: type as 'touchStart',
    touchPoints
  });

test('one finger paints, and two zoom without painting', async ({ page }) => {
  await open(page);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  const canvas = picture(page);
  const a = { ...(await on(canvas, 0.2, 0.5)), id: 1 };
  const b = { ...(await on(canvas, 0.8, 0.5)), id: 1 };
  await touch(cdp, 'touchStart', [a]);
  await touch(cdp, 'touchMove', [b]);
  await touch(cdp, 'touchEnd', []);
  expect(await alphas(page, POINTS)).toEqual([0, 0, 0, 255]);
  await undo(page).click();
  await expect(undo(page)).toBeDisabled();

  const width = (await canvas.boundingBox())!.width;
  const c = { ...(await on(canvas, 0.4, 0.3)), id: 1 };
  const d = { ...(await on(canvas, 0.6, 0.3)), id: 2 };
  await touch(cdp, 'touchStart', [c]);
  await touch(cdp, 'touchStart', [c, d]);
  await touch(cdp, 'touchMove', [
    { ...c, x: c.x - 50 },
    { ...d, x: d.x + 50 }
  ]);
  await touch(cdp, 'touchEnd', []);
  await expect(undo(page)).toBeDisabled();
  expect((await canvas.boundingBox())!.width).toBeGreaterThan(width * 1.2);
});

test('on a phone, the picture stays under the finger when the tools change', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 1100 });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await open(page);
  const a = { ...(await on(picture(page), 0.2, 0.5)), id: 1 };
  const b = { ...(await on(picture(page), 0.8, 0.5)), id: 1 };
  const before = await picture(page).boundingBox();
  await touch(cdp, 'touchStart', [a]);
  // The settings of the edge come with the first pixel that is taken away.
  await expect(page.getByRole('slider', { name: 'Soft edge' })).toBeVisible();
  expect(await picture(page).boundingBox()).toEqual(before);
  await touch(cdp, 'touchMove', [b]);
  await touch(cdp, 'touchEnd', []);
  expect(await alphas(page, POINTS)).toEqual([0, 0, 0, 255]);
});

test('a pen paints, while a palm on the screen does nothing', async ({ page }) => {
  const cdp = await page.context().newCDPSession(page);
  // Before the stroke, because it makes the controls larger and so moves the picture.
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await open(page);
  const from = await on(picture(page), 0.2, 0.5);
  const to = await on(picture(page), 0.8, 0.5);
  const palm = await on(picture(page), 0.5, 0.2);
  const pen = (
    type: 'mousePressed' | 'mouseMoved' | 'mouseReleased',
    p: { x: number; y: number }
  ) =>
    cdp.send('Input.dispatchMouseEvent', {
      type,
      ...p,
      button: 'left',
      buttons: type === 'mouseReleased' ? 0 : 1,
      clickCount: 1,
      pointerType: 'pen'
    });
  await pen('mousePressed', from);
  await touch(cdp, 'touchStart', [{ ...palm, id: 7 }]);
  await pen('mouseMoved', to);
  await pen('mouseReleased', to);
  await touch(cdp, 'touchEnd', []);
  expect(await alphas(page, POINTS)).toEqual([0, 0, 0, 255]);
  await undo(page).click();
  await expect(undo(page)).toBeDisabled();
});

test('a stroke on 4096 × 4096 pixels keeps up with the pointer', async ({ page }) => {
  await open(page, 4096, 4096);
  await pixels(page, POINTS);
  const a = await on(picture(page), 0.1, 0.1);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  // The first frame of a stroke makes copies; the ones after it are what the pointer feels.
  const box = (await picture(page).boundingBox())!;
  const times = await page.evaluate(
    async ({ box }) => {
      const stage = document.querySelector('[aria-label="Preview"]')!;
      const frame = () => new Promise((done) => requestAnimationFrame(done));
      const times: number[] = [];
      for (let i = 0; i < 40; i++) {
        const angle = i / 5;
        const start = performance.now();
        stage.dispatchEvent(
          new PointerEvent('pointermove', {
            pointerId: 1,
            pointerType: 'mouse',
            bubbles: true,
            clientX: box.x + box.width * (0.5 + 0.35 * Math.cos(angle)),
            clientY: box.y + box.height * (0.5 + 0.35 * Math.sin(angle))
          })
        );
        const handled = performance.now() - start;
        // The effect asks for a frame, and draws in it.
        await Promise.resolve();
        const waiting = performance.now();
        await frame();
        times.push(handled + performance.now() - waiting);
        await frame();
      }
      return times;
    },
    { box }
  );
  await page.mouse.up();
  const sorted = times.slice(1).sort((x, y) => x - y);
  const median = sorted[Math.floor(sorted.length / 2)]!;
  test.info().annotations.push({
    type: 'frames',
    description: `median ${median.toFixed(1)} ms, longest ${sorted.at(-1)!.toFixed(1)} ms`
  });
  expect(median).toBeLessThan(100);
});
