import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sentPictures } from '#lib/dashboard/pictures.ts';
import { createDoc } from '#lib/doc/create.ts';
import type { DesignDoc } from '#lib/doc/types.ts';
import { Thumbnails } from './thumbnail.ts';

/** `status` answers the coming uploads, `bytes` is the size of a picture of a side. */
function setUp(bytes = (side: number) => side, opened: DesignDoc | null = null) {
  const api = { status: 204, sent: [] as number[] };
  vi.stubGlobal('fetch', async (_: string, init: RequestInit) => {
    api.sent.push((init.body as Blob).size);
    return new Response(null, { status: api.status });
  });
  const drawn: { doc: DesignDoc; side: number }[] = [];
  const render = async (doc: DesignDoc, side: number) => {
    drawn.push({ doc, side });
    return new Blob([new Uint8Array(bytes(side))]);
  };
  const thumbnails = new Thumbnails('a', opened, render);
  return { thumbnails, api, drawn };
}

/** Longer than a browser without `requestIdleCallback` waits. */
const pass = (ms = 500) => vi.advanceTimersByTimeAsync(ms);

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  sentPictures.clear();
});

describe('thumbnails', () => {
  it('draws a saved design soon, at 512 px, and counts the upload', async () => {
    const { thumbnails, api, drawn } = setUp();
    const doc = createDoc();
    thumbnails.saved(doc);
    expect(drawn).toHaveLength(0);
    await pass();
    expect(drawn).toEqual([{ doc, side: 512 }]);
    expect([api.sent, sentPictures.get('a')]).toEqual([[512], 1]);
  });

  it('waits 30 s before the next one, which shows the newest design', async () => {
    const { thumbnails, drawn } = setUp();
    thumbnails.saved(createDoc());
    await pass();
    const last = createDoc();
    thumbnails.saved(createDoc());
    await pass(10_000);
    thumbnails.saved(last);
    await pass(19_000);
    expect(drawn).toHaveLength(1);
    await pass(1500);
    expect(drawn).toHaveLength(2);
    expect(drawn[1]!.doc).toBe(last);
  });

  it('makes one on leaving at once, and none after it', async () => {
    const { thumbnails, drawn } = setUp();
    thumbnails.saved(createDoc());
    await pass();
    thumbnails.saved(createDoc());
    thumbnails.leave();
    await pass(0);
    expect(drawn).toHaveLength(2);
    await pass(60_000);
    expect(drawn).toHaveLength(2);
  });

  it('makes one on leaving while the browser is not yet idle, and only one', async () => {
    const { thumbnails, drawn } = setUp();
    thumbnails.saved(createDoc());
    await pass(100);
    thumbnails.leave();
    await pass(60_000);
    expect(drawn).toHaveLength(1);
  });

  it('makes none on leaving when the picture is up to date', async () => {
    const { thumbnails, drawn } = setUp();
    thumbnails.saved(createDoc());
    await pass();
    thumbnails.leave();
    await pass(60_000);
    expect(drawn).toHaveLength(1);
  });

  it('makes one on leaving a design that was opened without a picture', async () => {
    const opened = createDoc();
    const { thumbnails, drawn } = setUp(undefined, opened);
    thumbnails.leave();
    await pass(0);
    expect(drawn.map((picture) => picture.doc)).toEqual([opened]);
  });

  it('makes none of a design that the server no longer holds', async () => {
    const { thumbnails, drawn } = setUp();
    thumbnails.saved(createDoc());
    await pass();
    // Waits for the 30 s to be over.
    thumbnails.saved(createDoc());
    thumbnails.drop();
    await pass(60_000);
    thumbnails.leave();
    await pass(0);
    expect(drawn).toHaveLength(1);
  });

  it('does not send one that was dropped while it waited for a slow upload', async () => {
    const { thumbnails, api, drawn } = setUp();
    let answer = () => {};
    vi.stubGlobal('fetch', async () => {
      api.sent.push(0);
      await new Promise<void>((done) => (answer = done));
      return new Response(null, { status: 204 });
    });
    thumbnails.saved(createDoc());
    await pass();
    thumbnails.saved(createDoc());
    await pass(31_000);
    thumbnails.drop();
    answer();
    await pass(0);
    expect([api.sent.length, drawn.length]).toEqual([1, 1]);
  });

  it('tries a failed picture again on leaving', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { thumbnails, api } = setUp();
    api.status = 500;
    thumbnails.saved(createDoc());
    await pass();
    api.status = 204;
    thumbnails.leave();
    await pass(0);
    expect([api.sent.length, sentPictures.get('a')]).toEqual([2, 1]);
  });

  it('draws a save that arrives after leaving', async () => {
    const { thumbnails, drawn } = setUp();
    thumbnails.leave();
    const doc = createDoc();
    thumbnails.saved(doc);
    await pass(0);
    expect(drawn.map((picture) => picture.doc)).toEqual([doc]);
  });

  it('draws a smaller one when the picture is too large for the server', async () => {
    const { thumbnails, api } = setUp((side) => (side === 512 ? 1024 * 1024 + 1 : side));
    thumbnails.saved(createDoc());
    await pass();
    expect(api.sent).toEqual([384]);
  });

  it('keeps a failure to itself and tries again with the next save', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { thumbnails, api } = setUp();
    api.status = 500;
    thumbnails.saved(createDoc());
    await pass();
    expect([warn.mock.calls.length, sentPictures.get('a')]).toEqual([1, undefined]);
    api.status = 204;
    thumbnails.saved(createDoc());
    await pass(31_000);
    expect(sentPictures.get('a')).toBe(1);
  });
});
