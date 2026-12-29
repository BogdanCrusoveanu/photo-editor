// The export dialog in the editor.

import { expect, test, type Page } from '@playwright/test';
import type { DesignDoc } from '../../src/lib/doc/types.ts';
import { openEditor } from './editor.ts';

/** A landscape design of 1000 by 500 with one empty frame. */
const DOC: DesignDoc = {
  version: 1,
  width: 1000,
  height: 500,
  dpi: 300,
  shape: { kind: 'rect', radius: 0 },
  lockRatio: false,
  background: { kind: 'none' },
  collage: null,
  items: [
    {
      id: 'frame',
      name: 'Photo',
      kind: 'photo',
      x: 500,
      y: 250,
      w: 200,
      h: 200,
      rotation: 0,
      opacity: 1,
      visible: true,
      lock: 'none',
      flipX: false,
      flipY: false,
      groupId: null,
      shape: { kind: 'rect', radius: 0 },
      content: null,
      adjust: { brightness: 0, contrast: 0, saturation: 0, warmth: 0 },
      stroke: null,
      shadow: null,
      cell: null
    }
  ]
};

const dialog = (page: Page) => page.getByRole('dialog', { name: 'Export' });
const button = (page: Page, name: string | RegExp) => dialog(page).getByRole('button', { name });

async function choose(page: Page, list: RegExp, option: string) {
  await dialog(page).getByRole('combobox', { name: list }).click();
  await page.getByRole('option', { name: option }).click();
}

async function openDialog(page: Page) {
  await page.keyboard.press('Control+e');
  await expect(dialog(page)).toBeVisible();
}

test.beforeEach(({ page }) => openEditor(page, 'Summer: "2026"', DOC));

test('the shortcut opens the dialog, which downloads what it says', async ({ page }) => {
  await openDialog(page);
  await expect(dialog(page).getByRole('textbox', { name: 'File name' })).toHaveValue('Summer 2026');
  await expect(dialog(page)).toContainText('1000 × 500 pixels');
  await expect(dialog(page)).toContainText('An empty frame will show as grey.');

  await choose(page, /^Format/, 'JPEG');
  await expect(dialog(page)).toContainText('Transparent areas will be white.');
  const download = page.waitForEvent('download');
  await button(page, 'Download JPEG').click();
  expect((await download).suggestedFilename()).toBe('Summer 2026.jpg');
  await expect(dialog(page)).toBeHidden();
});

test('the image is copied as a PNG of the chosen size', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openDialog(page);
  await choose(page, /^Size/, '2×');
  await button(page, 'Copy image').click();
  await expect(page.getByText('Image copied')).toBeVisible();
  const size = await page.evaluate(async () => {
    const [item] = await navigator.clipboard.read();
    const bitmap = await createImageBitmap(await item!.getType('image/png'));
    return [bitmap.width, bitmap.height];
  });
  expect(size).toEqual([2000, 1000]);
});

test('after an image that is too large, a smaller one is offered', async ({ page }) => {
  // As a browser does that cannot make a file of this size.
  await page.evaluate(() => (HTMLCanvasElement.prototype.toBlob = (done) => done(null)));
  await openDialog(page);
  await button(page, 'Download PNG').click();
  await expect(dialog(page).getByRole('alert')).toContainText('Choose a smaller size.');
  await button(page, 'Use 750 px width').click();
  await expect(dialog(page)).toContainText('750 × 375 pixels');
});

test('a canvas that stays blank is not downloaded', async ({ page }) => {
  // As a canvas does that is larger than the browser allows: nothing lands on it.
  await page.evaluate(() => {
    CanvasRenderingContext2D.prototype.fillRect = () => {};
    CanvasRenderingContext2D.prototype.drawImage = () => {};
    CanvasRenderingContext2D.prototype.fill = () => {};
  });
  await openDialog(page);
  await button(page, 'Download PNG').click();
  await expect(dialog(page).getByRole('alert')).toContainText('Choose a smaller size.');
});

test('a copy from before the dialog was closed leaves a later one alone', async ({ page }) => {
  // Each write to the clipboard waits until the test lets it end.
  await page.evaluate(() => {
    const ends: (() => void)[] = [];
    Object.assign(window, { ends });
    navigator.clipboard.write = () => new Promise<void>((done) => ends.push(done));
  });
  await openDialog(page);
  await button(page, 'Copy image').click();
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toBeHidden();
  await openDialog(page);
  await button(page, 'Copy image').click();

  await page.evaluate(() => (window as unknown as { ends: (() => void)[] }).ends[0]!());
  await expect(page.getByText('Image copied')).toBeVisible();
  await expect(button(page, 'Copy image')).toHaveAttribute('aria-busy', 'true');
});
