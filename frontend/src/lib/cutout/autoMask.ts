// The mask of the main subject of an image, from the server. See `api.md § Cutout`.

import { get, postImage } from '#lib/api/client.ts';
import type { Health } from '#lib/api/generated/Health.ts';
import type { Pixels } from './compose.ts';
import { settle } from './edges.ts';
import { paint } from './files.ts';

/** The longest side of the copy that is sent. */
const MAX_SENT_SIDE = 1600;

const masks = new WeakMap<Pixels, Uint8Array>();

/** Whether the server can remove backgrounds. If it does not say, asking for a mask will tell. */
export async function cutoutAvailable(): Promise<boolean> {
  try {
    return (await get<Health>('/api/health')).cutoutAvailable !== false;
  } catch {
    return true;
  }
}

/** A request that is on its way, and how many wait for it. */
type Pending = { mask: Promise<Uint8Array>; stop: AbortController; waiting: number };
const pending = new WeakMap<Pixels, Pending>();

async function ask(image: Pixels, signal: AbortSignal): Promise<Uint8Array> {
  const copy = await jpegCopy(image);
  signal.throwIfAborted();
  const answer = await postImage('/api/cutout/mask', copy, { signal });
  const mask = await scaled(answer, image);
  signal.throwIfAborted();
  masks.set(image, mask);
  return mask;
}

/**
 * One byte per pixel of the image, 255 = keep. Asked from the server once for each image, also if two
 * ask at the same time, so do not change what is returned. Throws an `ApiError`, or the reason of
 * `signal` once that is aborted.
 */
export async function getMask(image: Pixels, signal: AbortSignal): Promise<Uint8Array> {
  const known = masks.get(image);
  if (known) return known;
  signal.throwIfAborted();
  let request = pending.get(image);
  if (!request) {
    const stop = new AbortController();
    request = { mask: ask(image, stop.signal), stop, waiting: 0 };
    pending.set(image, request);
  }
  const mine = request;
  const over = new AbortController();
  mine.waiting++;
  try {
    return await new Promise<Uint8Array>((resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { signal: over.signal });
      mine.mask.then(resolve, reject);
    });
  } finally {
    over.abort();
    mine.waiting--;
    if (mine.waiting === 0) {
      if (pending.get(image) === mine) pending.delete(image);
      // Nobody waits any more. Does nothing if the answer is there.
      mine.stop.abort();
    }
  }
}

function context(canvas: HTMLCanvasElement, width: number, height: number) {
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('No canvas');
  ctx.imageSmoothingQuality = 'high';
  return ctx;
}

/** A small JPEG of the image, its transparent parts on white. */
async function jpegCopy(image: Pixels): Promise<Blob> {
  const full = document.createElement('canvas');
  const small = document.createElement('canvas');
  try {
    paint(full, image);
    const scale = Math.min(1, MAX_SENT_SIDE / Math.max(image.width, image.height));
    const width = Math.max(1, Math.round(image.width * scale));
    const height = Math.max(1, Math.round(image.height * scale));
    const ctx = context(small, width, height);
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(full, 0, 0, width, height);
    const blob = await new Promise<Blob | null>((done) => small.toBlob(done, 'image/jpeg', 0.92));
    if (!blob) throw new Error('No JPEG');
    return blob;
  } finally {
    full.width = full.height = small.width = small.height = 0;
  }
}

/** The grey picture of the server, at the size of the image. */
async function scaled(answer: Blob, { width, height }: Pixels): Promise<Uint8Array> {
  const bitmap = await createImageBitmap(answer, { colorSpaceConversion: 'none' });
  const canvas = document.createElement('canvas');
  try {
    const ctx = context(canvas, width, height);
    ctx.drawImage(bitmap, 0, 0, width, height);
    const { data } = ctx.getImageData(0, 0, width, height);
    const mask = new Uint8Array(width * height);
    for (let i = 0; i < mask.length; i++) mask[i] = data[i * 4]!;
    return settle(mask);
  } finally {
    bitmap.close();
    canvas.width = canvas.height = 0;
  }
}
