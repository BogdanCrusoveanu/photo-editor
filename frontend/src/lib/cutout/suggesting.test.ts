import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '#lib/api/client.ts';
import type { ScanRequest } from './scanner.ts';
import { CutoutSession } from './session.svelte.ts';
import { look, suggest } from './suggest.ts';
import { Suggesting, type Sources } from './suggesting.svelte.ts';

const W = 100;
const H = 80;

/** A black box on white, or on a colour that changes from corner to corner. */
function session(plain: boolean) {
  const data = new Uint8ClampedArray(W * H * 4).fill(255);
  for (let i = 0; i < W * H; i++) {
    const x = i % W;
    const y = Math.floor(i / W);
    if (x >= 20 && x < 50 && y >= 20 && y < 60) data.set([0, 0, 0], i * 4);
    else if (!plain) data.set([x * 2, y * 3, 0], i * 4);
  }
  return new CutoutSession({ width: W, height: H, data }, 'Test');
}

/** What the server would say: a circle on the right. */
const answer = Uint8Array.from({ length: W * H }, (_, i) =>
  Math.hypot((i % W) - 74.5, Math.floor(i / W) - 39.5) < 20 ? 255 : 0
);

function sources(more: Partial<Sources> = {}) {
  return {
    scan: (request: ScanRequest) =>
      Promise.resolve(
        'image' in request
          ? look(request.image)
          : { mask: request.mask, analysis: suggest(request.mask, W, H) }
      ),
    available: vi.fn(() => Promise.resolve(true)),
    getMask: vi.fn(() => Promise.resolve(answer)),
    ...more
  } satisfies Sources;
}

const labels = (suggesting: Suggesting) => suggesting.items.map(({ label }) => label);

describe('Suggesting', () => {
  it('asks the server if the image alone does not tell', async () => {
    const from = sources();
    const suggesting = new Suggesting(session(false), from);
    await suggesting.find();
    expect(from.getMask).toHaveBeenCalledOnce();
    expect(labels(suggesting)).toEqual(['Subject', 'Circle']);
  });

  it('adds what the server says, and keeps the one that is shown', async () => {
    let reply: (mask: Uint8Array) => void = () => {};
    const getMask = vi.fn(() => new Promise<Uint8Array>((resolve) => (reply = resolve)));
    const suggesting = new Suggesting(session(true), sources({ getMask }));
    const search = suggesting.find();
    await vi.waitFor(() => expect(getMask).toHaveBeenCalled());
    const shown = suggesting.shown;
    expect(shown?.label).toBe('Subject');
    expect(suggesting.searching).toBe(true);
    reply(answer);
    await search;
    expect(suggesting.shown).toBe(shown);
    expect(labels(suggesting)).toEqual(['Subject', 'Rectangle', 'Other subject', 'Circle']);
  });

  it('adds nothing that is there already', async () => {
    const s = session(true);
    const same = look(s.source)!.mask!;
    const suggesting = new Suggesting(s, sources({ getMask: () => Promise.resolve(same) }));
    await suggesting.find();
    expect(labels(suggesting)).toEqual(['Subject', 'Rectangle']);
  });

  it('finds a logo on white without the model', async () => {
    const from = sources({ available: () => Promise.resolve(false) });
    const suggesting = new Suggesting(session(true), from);
    await suggesting.find();
    expect(from.getMask).not.toHaveBeenCalled();
    expect(labels(suggesting)).toEqual(['Subject', 'Rectangle']);
  });

  it('sends nothing for an image that is transparent', async () => {
    const s = session(true);
    for (let i = 0; i < 1000; i++) s.source.data[i * 4 + 3] = 0;
    const from = sources();
    await new Suggesting(s, from).find();
    expect(from.available).not.toHaveBeenCalled();
    expect(from.getMask).not.toHaveBeenCalled();
  });

  it('shows what was chosen, also while the pointer rests on another one', async () => {
    const suggesting = new Suggesting(session(true), sources());
    await suggesting.find();
    suggesting.point(0);
    suggesting.choose(1);
    expect(suggesting.shownIndex).toBe(1);
  });

  it('cuts out in one step, as an outline or a shape', async () => {
    const s = session(true);
    const suggesting = new Suggesting(s, sources());
    await suggesting.find();
    expect(suggesting.use()).toBe(true);
    expect(suggesting.open).toBe(false);
    expect(s.mask[0]).toBe(0);
    expect(s.mask[30 * W + 30]).toBe(255);
    s.undo();
    expect(s.canUndo).toBe(false);

    await suggesting.find();
    suggesting.choose(1);
    expect(suggesting.use()).toBe(true);
    expect(s.values.crop).toEqual({ x: 20, y: 20, w: 30, h: 40 });
    expect(s.values.shape).toEqual({ kind: 'rect', radius: 0 });
    expect(s.isCut).toBe(false);
    s.undo();
    expect(s.canUndo).toBe(false);
    expect(s.untouched).toBe(true);
  });

  it('leaves the image and its history alone when it is ignored', async () => {
    const s = session(true);
    const suggesting = new Suggesting(s, sources());
    await suggesting.find();
    suggesting.point(1);
    suggesting.close();
    expect(suggesting.shown).toBeNull();
    expect(s.untouched && !s.canUndo && !s.canRedo).toBe(true);
  });

  it('stops looking when it is closed, and shows no late answer', async () => {
    let asked: AbortSignal | undefined;
    const getMask = vi.fn((_: unknown, signal: AbortSignal) => {
      asked = signal;
      return new Promise<Uint8Array>((_, reject) =>
        signal.addEventListener('abort', () => reject(signal.reason))
      );
    });
    const suggesting = new Suggesting(session(false), sources({ getMask }));
    const search = suggesting.find();
    await vi.waitFor(() => expect(getMask).toHaveBeenCalled());
    suggesting.close();
    await search;
    expect(asked?.aborted).toBe(true);
    expect(suggesting.open || suggesting.searching).toBe(false);
  });

  it('is quiet about a failed request, and asks again the next time', async () => {
    const getMask = vi
      .fn<Sources['getMask']>()
      .mockRejectedValueOnce(new ApiError(429, 'CUTOUT_BUSY', 'Busy.'))
      .mockResolvedValue(answer);
    const suggesting = new Suggesting(session(false), sources({ getMask }));
    await suggesting.find();
    expect(suggesting.open && !suggesting.searching).toBe(true);
    expect(suggesting.items).toEqual([]);
    await suggesting.find();
    expect(suggesting.items).toHaveLength(2);
    suggesting.close();
    await suggesting.find();
    expect(getMask).toHaveBeenCalledTimes(2);
  });

  it('starts by itself only once for an image, and not for one that is cut out', async () => {
    const s = session(true);
    await new Suggesting(s, sources()).start();
    expect(new Suggesting(s, sources()).start()).toBeUndefined();
    const cut = new CutoutSession(session(true).source, 'Test', answer);
    expect(new Suggesting(cut, sources()).start()).toBeUndefined();
  });
});
