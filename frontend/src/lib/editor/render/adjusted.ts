// Adjusted photos: made by the worker, one at a time, and kept by photo, values and size.
//
// While values change, such as under a slider, a copy of at most `DRAFT` pixels is adjusted. Once
// they have stayed for `SETTLE` ms, the size that the screen needs is.

import { isNeutral, type Adjust } from './adjust.ts';

export const DRAFT = 1024;
export const SETTLE = 250;
export const CACHE_BYTES = 256 * 1024 * 1024;
/** A source up to this side stays in the worker, for the next values. */
const KEPT_SIDE = 2048;
const SMALLEST = 256;

export type AdjustRequest = {
  id: number;
  /** Names the photo and the size of the source. */
  source: string;
  /** The whole photo, unless the worker has kept this source. */
  bitmap: ImageBitmap | null;
  keep: boolean;
  width: number;
  height: number;
  adjust: Adjust;
};
export type AdjustReply = { id: number; result: ImageBitmap | null };

export type AdjustJob = {
  assetId: string;
  image: HTMLImageElement;
  adjust: Adjust;
  width: number;
  height: number;
};
/** Works out one job. Never called again before the last one has ended. */
export type Adjuster = {
  run(job: AdjustJob): Promise<ImageBitmap>;
  destroy(): void;
};

/**
 * The size to adjust for a photo that is drawn `needed` pixels long: a power of two, so that not
 * every step of a zoom is a new one, and never more than the photo has.
 */
export function sizeFor(needed: number, width: number, height: number) {
  const long = Math.max(width, height);
  let side = SMALLEST;
  while (side < needed && side < long) side *= 2;
  const scale = Math.min(1, side / long);
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale))
  };
}

/** Oldest out first, by the bytes of the pixels. */
export class BitmapCache {
  private readonly entries = new Map<string, ImageBitmap>();
  bytes = 0;

  constructor(private readonly limit = CACHE_BYTES) {}

  get(key: string) {
    const bitmap = this.entries.get(key);
    // To the back of the line.
    if (bitmap) {
      this.entries.delete(key);
      this.entries.set(key, bitmap);
    }
    return bitmap;
  }

  set(key: string, bitmap: ImageBitmap) {
    this.delete(key);
    this.entries.set(key, bitmap);
    this.bytes += sizeOf(bitmap);
    // What is dropped is not closed: an item may still show it.
    for (const oldest of this.entries.keys()) {
      if (this.bytes <= this.limit) break;
      this.delete(oldest);
    }
  }

  clear() {
    this.entries.clear();
    this.bytes = 0;
  }

  private delete(key: string) {
    const bitmap = this.entries.get(key);
    if (!bitmap) return;
    this.bytes -= sizeOf(bitmap);
    this.entries.delete(key);
  }
}

const sizeOf = ({ width, height }: ImageBitmap) => width * height * 4;

type Wanted = AdjustJob & {
  key: string;
  /** What the item was when this was asked for. A result is not for a later one. */
  item?: Shown;
  done?: (result: ImageBitmap | null) => void;
};

type Shown = {
  assetId: string;
  values: string;
  settled: boolean;
  timer?: ReturnType<typeof setTimeout>;
  /** The newest result for this item, shown until the wanted one is there. */
  latest?: ImageBitmap;
  latestKey?: string;
};

const valuesOf = ({ brightness, contrast, saturation, warmth }: Adjust) =>
  `${brightness},${contrast},${saturation},${warmth}`;
const keyOf = ({ assetId, adjust, width, height }: AdjustJob) =>
  `${assetId}|${valuesOf(adjust)}|${width}x${height}`;

export class AdjustedImages {
  private readonly cache: BitmapCache;
  private readonly items = new Map<string, Shown>();
  /** The newest wish of each item, so that values that have passed are never worked out. */
  private readonly queue = new Map<string, Wanted>();
  private readonly failed = new Set<string>();
  private running: string | null = null;
  private adjuster: Adjuster | null = null;
  private destroyed = false;

  constructor(
    /** A result has arrived, or a slider has come to rest: draw again. */
    private readonly onchange: () => void,
    private readonly createAdjuster: () => Adjuster = createWorkerAdjuster,
    limit?: number
  ) {
    this.cache = new BitmapCache(limit);
  }

  /**
   * What to draw for an item now, or `null` for the original. `needed` is how long the whole photo
   * is on the canvas, in its pixels.
   */
  get(
    itemId: string,
    assetId: string,
    image: HTMLImageElement,
    adjust: Adjust,
    needed: number
  ): ImageBitmap | null {
    const values = valuesOf(adjust);
    if (isNeutral(adjust)) {
      this.reset(itemId, assetId, values);
      return null;
    }
    const item = this.itemOf(itemId, assetId, values);
    if (item.values !== values) {
      item.values = values;
      item.settled = false;
      clearTimeout(item.timer);
      item.timer = setTimeout(() => {
        item.settled = true;
        this.onchange();
      }, SETTLE);
    }
    const wanted = item.settled ? needed : Math.min(needed, DRAFT);
    const size = sizeFor(wanted, image.naturalWidth, image.naturalHeight);
    const job = { assetId, image, adjust, ...size };
    const key = keyOf(job);
    // What the item shows may be what is wanted, though the cache has let it go.
    const found = this.cache.get(key) ?? (item.latestKey === key ? item.latest : undefined);
    if (found) {
      item.latest = found;
      item.latestKey = key;
      this.queue.delete(itemId);
      return found;
    }
    // What waited for this item has passed.
    this.queue.delete(itemId);
    if (this.running !== key && !this.failed.has(key)) {
      this.queue.set(itemId, { ...job, key, item });
      this.pump();
    }
    return item.latest ?? null;
  }

  /** Lets go of what is held for items that the design no longer has. */
  keep(itemIds: ReadonlySet<string>) {
    for (const [itemId, { timer }] of this.items) {
      if (itemIds.has(itemId)) continue;
      clearTimeout(timer);
      this.items.delete(itemId);
      this.queue.delete(itemId);
    }
  }

  /** The whole photo adjusted, for an export. */
  full(assetId: string, image: HTMLImageElement, adjust: Adjust): Promise<ImageBitmap | null> {
    const size = { width: image.naturalWidth, height: image.naturalHeight };
    const job = { assetId, image, adjust, ...size };
    const key = keyOf(job);
    const found = this.cache.get(key);
    if (found) return Promise.resolve(found);
    return new Promise((done) => {
      this.queue.set(`full ${crypto.randomUUID()}`, { ...job, key, done });
      this.pump();
    });
  }

  destroy() {
    this.destroyed = true;
    for (const { timer } of this.items.values()) clearTimeout(timer);
    for (const { done } of this.queue.values()) done?.(null);
    this.queue.clear();
    this.items.clear();
    this.cache.clear();
    this.adjuster?.destroy();
    this.adjuster = null;
  }

  /**
   * An item that shows its original holds no result. It is still known, so that the next values are a
   * change, and start with a small copy.
   */
  private reset(itemId: string, assetId: string, values: string) {
    const item = this.items.get(itemId);
    if (item?.assetId === assetId && item.values === values) return;
    clearTimeout(item?.timer);
    this.items.set(itemId, { assetId, values, settled: true });
    this.queue.delete(itemId);
  }

  private itemOf(itemId: string, assetId: string, values: string) {
    let item = this.items.get(itemId);
    if (item?.assetId !== assetId) {
      clearTimeout(item?.timer);
      item = { assetId, values, settled: true };
      this.items.set(itemId, item);
    }
    return item;
  }

  private async pump() {
    if (this.running !== null) return;
    const [next] = this.queue;
    if (!next) return;
    const [itemId, job] = next;
    this.queue.delete(itemId);
    this.running = job.key;
    let result: ImageBitmap | null = this.cache.get(job.key) ?? null;
    try {
      this.adjuster ??= this.createAdjuster();
      result ??= await this.adjuster.run(job);
      this.cache.set(job.key, result);
    } catch {
      // The original stays on screen.
      this.failed.add(job.key);
    }
    this.running = null;
    if (this.destroyed) {
      job.done?.(null);
      return;
    }
    const item = this.items.get(itemId);
    // Also when the values have moved on: this is the newest there is.
    if (result && item && item === job.item) {
      item.latest = result;
      item.latestKey = job.key;
    }
    job.done?.(result);
    if (result) this.onchange();
    void this.pump();
  }
}

export function createWorkerAdjuster(): Adjuster {
  const worker = new Worker(new URL('./adjust.worker.ts', import.meta.url), { type: 'module' });
  let id = 0;
  let kept: string | null = null;
  let stopped = false;
  let waiting: ((reply: ImageBitmap | null) => void) | null = null;
  const settle = (result: ImageBitmap | null) => {
    waiting?.(result);
    waiting = null;
  };
  worker.onmessage = ({ data }: MessageEvent<AdjustReply>) => settle(data.result);
  worker.onerror = () => {
    kept = null;
    settle(null);
  };
  return {
    async run({ assetId, image, adjust, width, height }) {
      const source = `${assetId}|${width}x${height}`;
      const bitmap = source === kept ? null : await createImageBitmap(image);
      // No answer would come from a worker that has been stopped meanwhile.
      if (stopped) {
        bitmap?.close();
        throw new Error('The editor was closed.');
      }
      const keep = Math.max(width, height) <= KEPT_SIDE;
      if (bitmap && keep) kept = source;
      const result = await new Promise<ImageBitmap | null>((resolve) => {
        waiting = resolve;
        const request: AdjustRequest = {
          id: ++id,
          source,
          bitmap,
          keep,
          width,
          height,
          adjust
        };
        worker.postMessage(request, bitmap ? [bitmap] : []);
      });
      if (!result) {
        kept = null;
        throw new Error('The photo could not be adjusted.');
      }
      return result;
    },
    destroy() {
      stopped = true;
      worker.terminate();
      settle(null);
    }
  };
}
