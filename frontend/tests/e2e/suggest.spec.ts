// Suggestions of what to cut out, in a real browser. The test answers for the server.

import { expect, test, type Page } from '@playwright/test';

let sent = 0;

/** `available`: whether the server has the model. It then keeps the left half of every image. */
async function start(page: Page, available: boolean) {
  sent = 0;
  await page.route(
    (url) => url.pathname.startsWith('/api/'),
    (route) =>
      route.fulfill({
        json: { id: 'me', email: 'me@example.com', displayName: 'Me', cutoutAvailable: available }
      })
  );
  await page.goto('/png');
  await expect(page.getByRole('button', { name: 'Choose a file' })).toBeVisible();
  const mask = await page.evaluate(async () => {
    const canvas = new OffscreenCanvas(800, 600);
    const ctx = canvas.getContext('2d')!;
    ctx.fillRect(0, 0, 800, 600);
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, 400, 600);
    return [...new Uint8Array(await (await canvas.convertToBlob()).arrayBuffer())];
  });
  await page.route('**/api/cutout/mask', async (route) => {
    sent++;
    await new Promise((done) => setTimeout(done, 300));
    await route.fulfill({ body: Buffer.from(mask), contentType: 'image/png' }).catch(() => {});
  });
}

/** A black disc on white, or on a gradient, 800 × 600. */
async function paste(page: Page, plain: boolean) {
  await page.evaluate(async (plain) => {
    const canvas = new OffscreenCanvas(800, 600);
    const ctx = canvas.getContext('2d')!;
    const gradient = ctx.createLinearGradient(0, 0, 800, 600);
    gradient.addColorStop(0, plain ? '#fff' : '#f00');
    gradient.addColorStop(1, plain ? '#fff' : '#00f');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 800, 600);
    ctx.fillStyle = '#000';
    ctx.beginPath();
    ctx.arc(300, 250, 150, 0, 2 * Math.PI);
    ctx.fill();
    const data = new DataTransfer();
    const blob = await canvas.convertToBlob({ type: 'image/png' });
    data.items.add(new File([blob], 'logo.png', { type: 'image/png' }));
    window.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, cancelable: true }));
  }, plain);
}

const bar = (page: Page) => page.getByRole('group', { name: 'Suggestions' });
const undo = (page: Page) => page.getByLabel('Undo', { exact: true });
const size = (page: Page) => page.getByRole('status').filter({ hasText: ' px' });

test('a logo on white is suggested without the model, and used with Enter', async ({ page }) => {
  await start(page, false);
  await paste(page, true);
  await expect(bar(page)).toContainText('Found a subject');
  await expect(page.locator('svg.outline')).toBeVisible();
  await expect(undo(page)).toBeDisabled();

  await bar(page).getByRole('button', { name: 'Circle' }).click();
  await page.keyboard.press('Enter');
  await expect(bar(page)).toBeHidden();
  await expect(size(page)).toHaveText('300 × 300 px');
  await undo(page).click();
  await expect(size(page)).toHaveText('800 × 600 px');
  await expect(undo(page)).toBeDisabled();
  expect(sent).toBe(0);
});

test('Escape ignores it, and the button brings it back', async ({ page }) => {
  await start(page, false);
  await paste(page, true);
  await expect(bar(page)).toContainText('Found a subject');
  await page.keyboard.press('Escape');
  await expect(bar(page)).toBeHidden();
  await expect(page.locator('svg.outline')).toBeHidden();
  await expect(undo(page)).toBeDisabled();
  await page.getByRole('button', { name: 'Suggestions' }).click();
  await expect(bar(page)).toContainText('Found a subject');
  await page.keyboard.press('Enter');
  await expect(page.getByText('Background removed')).toBeVisible();
  await expect(undo(page)).toBeEnabled();
});

test('with the switch off nothing is sent until the user asks', async ({ page }) => {
  await start(page, true);
  await page.getByRole('switch', { name: 'Suggest automatically' }).uncheck();
  await page.reload();
  await expect(page.getByRole('switch', { name: 'Suggest automatically' })).not.toBeChecked();
  await paste(page, false);
  await expect(size(page)).toBeVisible();
  await page.waitForTimeout(800);
  await expect(bar(page)).toBeHidden();
  expect(sent).toBe(0);
  await page.getByRole('button', { name: 'Suggestions' }).click();
  await expect(bar(page)).toContainText('Found a subject');
  expect(sent).toBe(1);
});

test('a tool closes the search, and removing the background shares its request', async ({
  page
}) => {
  await start(page, true);
  await paste(page, false);
  await expect(bar(page)).toContainText('Looking for the subject');
  await page.waitForRequest('**/api/cutout/mask');
  await page.getByRole('button', { name: 'Remove background' }).click();
  await expect(bar(page)).toBeHidden();
  await expect(page.getByText('Background removed')).toBeVisible();
  expect(sent).toBe(1);

  await paste(page, false);
  await expect(bar(page)).toBeVisible();
  await page.keyboard.press('b');
  await expect(bar(page)).toBeHidden();
  await page.waitForTimeout(800);
  await expect(bar(page)).toBeHidden();
});

test('nothing found is said calmly', async ({ page }) => {
  await start(page, false);
  await paste(page, false);
  await expect(bar(page)).toContainText('No clear subject found. Choose a shape or use the brush.');
});

test('a new image cancels the search for the old one', async ({ page }) => {
  await start(page, true);
  const cancelled = page.waitForEvent('requestfailed', (request) =>
    request.url().endsWith('/api/cutout/mask')
  );
  const asked = page.waitForRequest('**/api/cutout/mask');
  await paste(page, false);
  await asked;
  await paste(page, true);
  await cancelled;
  await expect(bar(page).getByRole('button', { name: 'Circle' })).toBeVisible();
});

test('the outline fits after a crop, and an empty image gets no suggestions', async ({ page }) => {
  await start(page, false);
  await paste(page, true);
  await bar(page).getByRole('button', { name: 'Circle' }).click();
  await page.keyboard.press('Enter');
  await expect(size(page)).toHaveText('300 × 300 px');
  // Every size that the outline is ever drawn at.
  await page.evaluate(() => {
    const seen: string[] = ((window as unknown as { seen: string[] }).seen = []);
    const look = () => {
      const box = document.querySelector('svg.outline')?.getAttribute('viewBox');
      if (box) seen.push(box);
    };
    new MutationObserver(look).observe(document, {
      subtree: true,
      childList: true,
      attributes: true
    });
  });
  await page.getByRole('button', { name: 'Suggestions' }).click();
  await expect(page.locator('svg.outline')).toBeVisible();
  const seen = await page.evaluate(() => (window as unknown as { seen: string[] }).seen);
  expect([...new Set(seen)]).toEqual(['0 0 800 600']);
  await page.keyboard.press('Escape');

  // The wand takes away every colour.
  await page.keyboard.press('w');
  await page.getByRole('slider', { name: 'Tolerance' }).press('End');
  await page.getByRole('img', { name: /^Your picture/ }).click();
  // Closing the wand would cancel a click that is still being worked out.
  await expect(page.getByRole('group', { name: 'Preview', exact: true })).toHaveAttribute(
    'aria-busy',
    'false'
  );
  await page.keyboard.press('w');
  await expect(page.getByText('There is nothing left to show')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Suggestions' })).toBeDisabled();
});

test('the page says what is sent to find the subject', async ({ page }) => {
  await start(page, true);
  await expect(page.getByText('A small copy is sent to this server')).toBeVisible();
  await page.getByRole('switch', { name: 'Suggest automatically' }).uncheck();
  await expect(page.getByText('until you ask for suggestions')).toBeVisible();
  await start(page, false);
  await expect(page.getByText('looked for in your browser. Nothing is sent.')).toBeVisible();
});
