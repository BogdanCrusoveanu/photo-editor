import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Asset } from '#lib/api/generated/Asset.ts';
import type { Pixels } from '#lib/cutout/compose.ts';
import type { Opened } from '#lib/cutout/files.ts';
import { CutoutSession } from '#lib/cutout/session.svelte.ts';
import { applyEdit, takeEdited, type Editing } from './editPhoto.ts';

const server = vi.fn<typeof fetch>();
beforeEach(() => {
  server.mockReset().mockImplementation(async () => new Response('{}'));
  vi.stubGlobal('fetch', server);
});
afterEach(() => {
  vi.unstubAllGlobals();
  takeEdited('');
});

const beach = { id: 'beach', kind: 'upload', name: 'Beach' } as Asset;

/** The cutout `cut` of `beach`, or with `savedName: null` that photo itself, with this name typed in. */
function editing(typed: string, savedName: string | null = 'Beach cutout'): Editing {
  const pixels: Pixels = { width: 2, height: 1, data: new Uint8ClampedArray(8).fill(255) };
  const isCutout = savedName !== null;
  const mask = Uint8Array.from([255, isCutout ? 0 : 255]);
  return {
    session: new CutoutSession(pixels, typed, mask),
    opened: { pixels, name: 'Beach', scaled: false, original: null } satisfies Opened,
    designId: 'd',
    itemId: 'p',
    from: isCutout ? 'cut' : 'beach',
    savedName,
    source: beach
  };
}

const idle = () => new AbortController().signal;

test('a new name alone renames the cutout that is there', async () => {
  await applyEdit(editing('  Sunny '), idle());
  expect(server).toHaveBeenCalledTimes(1);
  const [path, init] = server.mock.calls[0]!;
  expect([path, init!.method, init!.body]).toEqual([
    '/api/assets/cut',
    'PATCH',
    JSON.stringify({ name: 'Sunny' })
  ]);
  expect(takeEdited('d')).toBeNull();
});

test.each([
  ['the same name', editing('Beach cutout')],
  ['an empty name', editing('  ')],
  ['a photo that is not a cutout', editing('Sunny', null)]
])('nothing is sent for %s', async (_, edit) => {
  await applyEdit(edit, idle());
  expect(server).not.toHaveBeenCalled();
  expect(takeEdited('d')).toBeNull();
});

test('a rename that fails is reported, and one that was left says so', async () => {
  server.mockRejectedValueOnce(new TypeError('offline'));
  await expect(applyEdit(editing('Sunny'), idle())).rejects.toMatchObject({ code: 'OFFLINE' });
  const left = new AbortController();
  const applied = applyEdit(editing('Sunny'), left.signal);
  left.abort();
  await expect(applied).rejects.toBe(left.signal.reason);
});

test('bringing everything back swaps in the original, without an upload', async () => {
  const edit = editing('Beach cutout');
  edit.session.changeMask({ x: 1, y: 0, w: 1, h: 1 }, Uint8Array.from([255]));
  await applyEdit(edit, idle());
  expect(server).not.toHaveBeenCalled();
  expect(takeEdited('d')).toEqual({ designId: 'd', itemId: 'p', from: 'cut', to: beach });
});
