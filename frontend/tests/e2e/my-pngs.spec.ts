// Saving PNGs, finding them under "My PNGs" and using them, in a real browser. The test answers for
// the server, and searches as it does.

import { readFile } from 'node:fs/promises';
import { expect as baseExpect, test, type Page } from '@playwright/test';
import { createDoc } from '../../src/lib/doc/create.ts';
import type { DesignDoc, PhotoItem } from '../../src/lib/doc/types.ts';

// The development server builds each page the first time it is opened.
const expect = baseExpect.configure({ timeout: 15_000 });
// A step that cannot work fails soon, not at the end of the test.
test.use({ actionTimeout: 15_000 });

type Png = { id: string; name: string; kind: string; createdAt: number };

const key = (name: string) => name.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');

async function serve(page: Page, names: string[] = [], displayName = 'Me') {
  const files = new Map<string, Buffer>();
  const pngs: Png[] = [];
  const add = (name: string, file: Buffer) => {
    const id = `png${pngs.length + 1}`;
    const more = { mime: 'image/png', byteSize: 1, width: 800, height: 600, sourceAssetId: null };
    const png = { id, name, kind: 'cutout', createdAt: Date.UTC(2026, 11, 31), ...more };
    pngs.unshift(png);
    files.set(id, file);
    return png;
  };
  const design = (id: string, doc = createDoc()) => ({
    id,
    name: `Design ${id}`,
    width: doc.width,
    height: doc.height,
    shape: doc.shape,
    revision: 1,
    hasThumbnail: true,
    createdAt: 0,
    updatedAt: 0,
    doc
  });
  const designs = new Map(['one', 'two'].map((id) => [id, design(id)]));
  /** Which designs were saved, with how many times. */
  const saves: string[] = [];
  const state = { pngs, designs, saves, delay: (q: string) => q.length * 0, inUse: 0 };

  await page.route(
    (url) => url.pathname.startsWith('/api/'),
    async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      const [what, id, part] = url.pathname.split('/').slice(2);
      const method = request.method();
      if (what === 'auth') {
        return route.fulfill({ json: { id: 'me', email: 'me@example.com', displayName } });
      }
      if (what === 'designs') {
        if (method === 'POST') {
          designs.set('new', design('new', request.postDataJSON().doc));
          return route.fulfill({ status: 201, json: designs.get('new') });
        }
        if (part) return route.fulfill({ status: 204 });
        if (!id) return route.fulfill({ json: { items: [...designs.values()], nextCursor: null } });
        const found = designs.get(id)!;
        if (method === 'PUT') {
          saves.push(id);
          found.doc = request.postDataJSON().doc as DesignDoc;
          found.revision++;
        }
        return route.fulfill({ json: found });
      }
      if (what !== 'assets') return route.fulfill({ json: { items: [], nextCursor: null } });
      if (method === 'POST') {
        const body = request.postDataBuffer()!;
        const name = /name="name"\r\n\r\n([^\r]*)/.exec(body.toString('utf8'))![1]!;
        const start = body.indexOf('\r\n\r\n', body.indexOf('name="file"')) + 4;
        return route.fulfill({
          status: 201,
          json: add(name, body.subarray(start, body.indexOf('\r\n--', start)))
        });
      }
      if (!id) {
        const q = url.searchParams.get('q') ?? '';
        const kind = url.searchParams.get('kind');
        const words = key(q).split(/\s+/);
        const items = pngs.filter(
          (png) =>
            (!kind || png.kind === kind) && words.every((word) => key(png.name).includes(word))
        );
        await new Promise((resolve) => setTimeout(resolve, state.delay(q)));
        return route.fulfill({ json: { items, nextCursor: null } });
      }
      if (part) return route.fulfill({ body: files.get(id), contentType: 'image/png' });
      const index = pngs.findIndex((png) => png.id === id);
      if (method === 'PATCH') pngs[index]!.name = request.postDataJSON().name;
      if (method === 'DELETE') {
        if (state.inUse) {
          const message = `It is used in ${state.inUse} designs.`;
          return route.fulfill({ status: 409, json: { error: { code: 'ASSET_IN_USE', message } } });
        }
        pngs.splice(index, 1);
        return route.fulfill({ status: 204 });
      }
      return route.fulfill({ json: pngs[index] });
    }
  );
  await page.goto('/pngs');
  await expect(page.getByRole('heading', { name: 'My PNGs' })).toBeVisible();
  if (names.length > 0) {
    const file = Buffer.from(await picture(page));
    for (const name of names) add(name, file);
    await page.reload();
    await expect(cards(page).first()).toBeVisible();
  }
  return state;
}

const picture = (page: Page) =>
  page.evaluate(async () => {
    const canvas = new OffscreenCanvas(800, 600);
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#ff0000';
    ctx.fillRect(200, 0, 400, 600);
    return [...new Uint8Array(await (await canvas.convertToBlob()).arrayBuffer())];
  });

async function paste(page: Page) {
  await expect(page.getByRole('button', { name: 'Choose a file' })).toBeVisible();
  const bytes = await picture(page);
  await page.evaluate((bytes) => {
    const data = new DataTransfer();
    data.items.add(new File([new Uint8Array(bytes)], 'image.png', { type: 'image/png' }));
    window.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, cancelable: true }));
  }, bytes);
  await expect(nameField(page)).toBeVisible();
}

const cards = (page: Page) => page.getByRole('list', { name: 'My PNGs' }).getByRole('listitem');
const search = (page: Page) => page.getByRole('searchbox');
const nameField = (page: Page) => page.getByRole('textbox', { name: 'Name', exact: true });
const trim = (page: Page) => page.getByRole('checkbox', { name: 'Trim empty edges' });

async function choose(page: Page, name: string, action: string) {
  await page.getByRole('button', { name: `Actions for ${name}` }).click();
  await page.getByRole('menuitem', { name: action }).click();
}

test('paste, name, save, reload, find without accents, download', async ({ page }) => {
  await serve(page);
  await expect(page.getByRole('link', { name: 'Create a PNG' })).toBeFocused();
  await page.getByRole('link', { name: 'Create a PNG' }).click();
  await paste(page);
  await nameField(page).fill('Logo roșu');
  await page.keyboard.press('Control+s');
  await expect(page.getByText('Saved to My PNGs', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Open My PNGs' }).click();
  await expect(cards(page)).toHaveCount(1);

  await page.reload();
  await expect(search(page)).toBeFocused();
  await page.keyboard.type('logo rosu');
  await expect(page).toHaveURL(/\/pngs\?q=logo\+rosu$/);
  await expect(cards(page)).toHaveText(/Logo roșu.*800 × 600 px.*Dec 31, 2026/s);

  const waiting = page.waitForEvent('download');
  await choose(page, 'Logo roșu', 'Download');
  const download = await waiting;
  expect(download.suggestedFilename()).toBe('Logo roșu.png');
  expect((await readFile(await download.path())).subarray(1, 4).toString()).toBe('PNG');

  await search(page).fill('xyz');
  await expect(page.getByText('No PNG named “xyz”')).toBeVisible();
  await page.getByRole('button', { name: 'Clear search' }).click();
  await expect(cards(page)).toHaveCount(1);
  await expect(page).toHaveURL(/\/pngs$/);
  await expect(search(page)).toBeFocused();
});

test('an empty name gets the focus', async ({ page }) => {
  const { pngs } = await serve(page);
  await page.goto('/png');
  await paste(page);
  await nameField(page).fill(' ');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(nameField(page)).toBeFocused();
  await expect(page.getByText('Enter a name to save it.')).toBeVisible();
  expect(pngs).toEqual([]);
});

test('editing a saved PNG makes a second one, and leaving asks', async ({ page }) => {
  const { pngs } = await serve(page, ['Logo']);
  await choose(page, 'Logo', 'Edit');
  await expect(nameField(page)).toHaveValue('Logo');
  await trim(page).check();
  await expect(nameField(page)).toHaveValue('Logo 2');

  const dialog = page.getByRole('alertdialog');
  await page.getByRole('link', { name: 'My PNGs' }).click();
  await dialog.getByRole('button', { name: 'Stay' }).click();
  await expect(page).toHaveURL(/\/png\?from=png1$/);

  await nameField(page).fill('');
  await page.goBack();
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(nameField(page)).toBeFocused();
  expect(pngs).toHaveLength(1);

  await nameField(page).fill('Logo 2');
  await page.goBack();
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(cards(page)).toHaveCount(2);
  expect(pngs.map(({ name }) => name)).toEqual(['Logo 2', 'Logo']);

  await choose(page, 'Logo 2', 'Edit');
  await trim(page).check();
  await page.getByRole('link', { name: 'Designs' }).click();
  await dialog.getByRole('button', { name: 'Leave without saving' }).click();
  await expect(page.getByRole('heading', { name: 'Designs' })).toBeVisible();
  expect(pngs).toHaveLength(2);
});

test('typing fast never shows results of an older search', async ({ page }) => {
  const state = await serve(page, ['ab', 'a']);
  // The shorter the search, the later its answer.
  state.delay = (q) => (q === 'a' ? 900 : 50);
  const answered = page.waitForResponse((response) => response.url().endsWith('q=a'));
  await search(page).pressSequentially('ab', { delay: 300 });
  await expect(cards(page)).toHaveText([/^\s*ab /]);
  await answered;
  await page.waitForTimeout(100);
  await expect(cards(page)).toHaveText([/^\s*ab /]);
  await expect(page).toHaveURL(/\?q=ab$/);
});

async function openPanel(page: Page) {
  const button = page.locator('[data-panel="photos"]');
  await expect(button).toBeVisible();
  // The editor remembers which panel was open.
  if ((await button.getAttribute('aria-pressed')) !== 'true') await button.click();
  return page.getByRole('complementary', { name: 'Photos' });
}

const photosIn = (doc: DesignDoc) =>
  doc.items.map((item) => (item as PhotoItem).content?.assetId ?? null);

test('the same PNG goes on top of two designs from the editor panel', async ({ page }) => {
  const { designs } = await serve(page, ['Logo', 'Sign']);
  for (const id of ['one', 'two']) {
    await page.goto(`/design/${id}`);
    const panel = await openPanel(page);
    await panel.getByRole('button', { name: 'My PNGs' }).click();
    await panel.getByRole('searchbox').fill('logo');
    await expect(panel.getByRole('listitem')).toHaveCount(1);
    await panel.getByRole('button', { name: 'Add Logo' }).click();
    await page.keyboard.press('Control+s');
    await expect.poll(() => photosIn(designs.get(id)!.doc)).toEqual(['png1']);
    // Not cut off to fill the design.
    expect(designs.get(id)!.doc.items[0]).toMatchObject({ w: 648, h: 486 });
  }
});

test('renaming shows in an editor that is open, and changes no design', async ({
  page,
  context
}) => {
  const state = await serve(page, ['Logo']);
  await page.goto('/design/one');
  const panel = await openPanel(page);
  await panel.getByRole('button', { name: 'Add Logo' }).click();
  await page.keyboard.press('Control+s');
  await expect.poll(() => state.saves.length).toBeGreaterThan(0);
  const before = [state.saves.length, JSON.stringify(state.designs.get('one')!.doc)];

  const other = await context.newPage();
  await serve(other, ['Logo']);
  await choose(other, 'Logo', 'Rename');
  await expect(other.getByRole('textbox', { name: 'PNG name' })).toBeFocused();
  await other.keyboard.type('Sigla');
  await other.keyboard.press('Enter');
  await expect(cards(other)).toHaveText(/Sigla/);
  await expect(panel.getByRole('button', { name: 'Add Sigla' })).toBeVisible();

  await page.bringToFront();
  await panel.getByRole('button', { name: 'Actions for Sigla' }).click();
  await page.getByRole('menuitem', { name: 'Rename' }).click();
  await expect(panel.getByRole('textbox', { name: 'Name' })).toBeFocused();
  await page.keyboard.type('Semn');
  await page.keyboard.press('Enter');
  await expect(panel.getByRole('button', { name: 'Add Semn' })).toBeFocused();
  await expect(cards(other)).toHaveText(/Semn/);
  await page.waitForTimeout(1500);
  expect([state.saves.length, JSON.stringify(state.designs.get('one')!.doc)]).toEqual(before);
});

test('a PNG in use stays, and says how many designs have it', async ({ page }) => {
  const state = await serve(page, ['Logo']);
  state.inUse = 2;
  await choose(page, 'Logo', 'Delete');
  await page.getByRole('button', { name: 'Delete PNG' }).click();
  await expect(page.getByText('It is used in 2 designs.')).toBeVisible();
  await expect(cards(page)).toHaveCount(1);
  state.inUse = 0;
  await choose(page, 'Logo', 'Delete');
  await page.getByRole('button', { name: 'Delete PNG' }).click();
  await expect(page.getByRole('link', { name: 'Create a PNG' })).toBeFocused();
});

test('at 360 px, with the keyboard alone: into a latest and a new design', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 700 });
  const { designs } = await serve(
    page,
    ['Logo', 'A very long name that does not fit in a card'],
    'Alexandrina Constantinescu'
  );
  const overflow = () =>
    page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    );
  expect(await overflow()).toBe(0);
  const account = (await page.getByRole('button', { name: 'Alexandrina' }).boundingBox())!;
  const links = (await page.getByRole('navigation', { name: 'Main' }).boundingBox())!;
  expect(account.x).toBeGreaterThanOrEqual(links.x + links.width);
  expect(account.x + account.width).toBeLessThanOrEqual(360);
  expect(account.width).toBeGreaterThan(50);
  const tabTo = async (name: string | RegExp) => {
    const target = page.getByRole('button', { name });
    await expect(target).toBeVisible();
    for (let i = 0; i < 20; i++) {
      if (await target.evaluate((node) => node === document.activeElement)) return;
      await page.keyboard.press('Tab');
    }
    await expect(target).toBeFocused();
  };

  await expect(search(page)).toBeFocused();
  await page.keyboard.type('logo');
  await expect(cards(page)).toHaveCount(1);
  await tabTo('Actions for Logo');
  await page.keyboard.press('Enter');
  await page.keyboard.press('r');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('textbox', { name: 'PNG name' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Use Logo in a design' })).toBeFocused();

  await page.keyboard.press('Enter');
  await tabTo(/Design two/);
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/design\/two$/);
  await expect.poll(() => photosIn(designs.get('two')!.doc)).toEqual(['png1']);

  await page.goto('/pngs?q=logo');
  await expect(search(page)).toHaveValue('logo');
  await tabTo('Use Logo in a design');
  await page.keyboard.press('Enter');
  await tabTo('New design');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('radio', { name: 'Square' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/design\/new$/);
  await expect.poll(() => photosIn(designs.get('new')!.doc)).toEqual(['png1']);
});
