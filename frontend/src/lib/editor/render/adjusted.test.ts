import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { AdjustedImages, BitmapCache, DRAFT, SETTLE, sizeFor, type AdjustJob } from './adjusted.ts';

const image = { naturalWidth: 4000, naturalHeight: 3000 } as HTMLImageElement;
const bitmap = (width: number, height: number) => ({ width, height }) as ImageBitmap;
const values = (brightness: number) => ({ brightness, contrast: 0, saturation: 0, warmth: 0 });

/** A worker that answers when it is told to. */
function setup() {
  const jobs: AdjustJob[] = [];
  const answers: (() => void)[] = [];
  const adjusted = new AdjustedImages(
    () => {},
    () => ({
      run: (job) => {
        jobs.push(job);
        return new Promise((resolve) => answers.push(() => resolve(bitmap(job.width, job.height))));
      },
      destroy: () => {}
    })
  );
  const get = (brightness: number, needed = 2000) =>
    adjusted.get('item', 'photo', image, values(brightness), needed);
  const answer = async () => {
    answers.shift()!();
    await vi.advanceTimersByTimeAsync(0);
  };
  return { adjusted, jobs, get, answer };
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

test('a size is a power of two, at most that of the photo', () => {
  expect(sizeFor(700, 4000, 3000)).toEqual({ width: 1024, height: 768 });
  expect(sizeFor(9000, 4000, 3000)).toEqual({ width: 4000, height: 3000 });
  expect(sizeFor(10, 100, 50)).toEqual({ width: 100, height: 50 });
});

describe('AdjustedImages', () => {
  test('gives nothing until the result is there, and then works it out once', async () => {
    const { get, answer, jobs } = setup();
    expect(get(10)).toBeNull();
    expect(get(10)).toBeNull();
    await answer();
    expect(get(10)).toMatchObject({ width: 2048, height: 1536 });
    expect(jobs).toHaveLength(1);
  });

  test('adjusts a small copy while the values move, and the needed size after', async () => {
    const { get, answer, jobs } = setup();
    get(10);
    await answer();
    // The slider moves: what was there stays on screen.
    expect(get(20)).toMatchObject({ width: 2048 });
    expect(jobs.at(-1)).toMatchObject({ width: DRAFT });
    await answer();
    expect(get(20)).toMatchObject({ width: DRAFT });
    expect(jobs).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(SETTLE);
    get(20);
    expect(jobs.at(-1)).toMatchObject({ width: 2048 });
  });

  test('skips values that have passed while the worker was busy', async () => {
    const { get, answer, jobs } = setup();
    for (const brightness of [1, 2, 3, 4]) get(brightness);
    await answer();
    await answer();
    expect(jobs.map((job) => job.adjust.brightness)).toEqual([1, 4]);
  });

  test('shows an older result while a newer one is on its way', async () => {
    const { get, answer } = setup();
    get(1);
    get(2);
    await answer();
    expect(get(3)).not.toBeNull();
  });

  test('forgets the old result when all goes back to zero', async () => {
    const { get, answer, jobs } = setup();
    get(10);
    await answer();
    expect(get(0)).toBeNull();
    // Not the one for 10, and a small copy first.
    expect(get(20)).toBeNull();
    expect(jobs.at(-1)).toMatchObject({ width: DRAFT });
  });

  test('does not show a result that was asked for before a reset', async () => {
    const { get, answer } = setup();
    get(10);
    get(0);
    get(20);
    await answer();
    expect(get(20)).toBeNull();
  });

  test('lets go of items that are no longer there', async () => {
    const { adjusted, get, answer } = setup();
    get(1);
    get(2);
    adjusted.keep(new Set());
    await answer();
    expect(get(3)).toBeNull();
  });

  test('gives the whole photo for an export', async () => {
    const { adjusted, answer } = setup();
    const full = adjusted.full('photo', image, values(5));
    await answer();
    expect(await full).toMatchObject({ width: 4000, height: 3000 });
  });
});

test('the cache drops the oldest when it is full', () => {
  const cache = new BitmapCache(100);
  cache.set('a', bitmap(4, 2));
  cache.set('b', bitmap(4, 2));
  cache.set('c', bitmap(4, 2));
  cache.get('a');
  cache.set('d', bitmap(4, 2));
  expect(['a', 'b', 'c', 'd'].filter((key) => cache.get(key))).toEqual(['a', 'c', 'd']);
  expect(cache.bytes).toBe(96);
});
