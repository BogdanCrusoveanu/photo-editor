// What a photo and its mask come to, without the tools of the PNG creator.

import type { Pixels } from './compose.ts';

export type FinishRequest = { source: Pixels; mask: Uint8Array };
/** `picture` is `null` if nothing of the photo is left. */
export type FinishReply = { picture: Pixels | null } | { failed: true };

/**
 * The photo without what the mask removes, as large as it was, with a clean edge. `null` if nothing
 * is left. Throws the reason of `signal` once that is aborted. The pixels of `source` go to the worker
 * and are gone afterwards, because a copy of a large photo takes 200 MB.
 */
export function finish(request: FinishRequest, signal: AbortSignal): Promise<Pixels | null> {
  signal.throwIfAborted();
  const worker = new Worker(new URL('./finish.worker.ts', import.meta.url), { type: 'module' });
  const abort = new AbortController();
  return new Promise<Pixels | null>((resolve, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason), { signal: abort.signal });
    worker.onmessage = ({ data }: MessageEvent<FinishReply>) =>
      'failed' in data ? reject(new Error('No cutout')) : resolve(data.picture);
    worker.onerror = () => reject(new Error('No cutout'));
    worker.postMessage(request, [request.source.data.buffer]);
  }).finally(() => {
    abort.abort();
    worker.terminate();
  });
}

/**
 * Which parts of `source` a finished cutout of it kept, one byte per pixel, or `null` if the two do
 * not show the same area. Both have the same size here.
 */
export function maskOf(source: Pixels, cutout: Pixels): Uint8Array | null {
  if (source.width !== cutout.width || source.height !== cutout.height) return null;
  const mask = new Uint8Array(source.width * source.height);
  for (let i = 0; i < mask.length; i++) {
    const before = source.data[i * 4 + 3]!;
    const after = cutout.data[i * 4 + 3]!;
    // What was clear from the start was not removed.
    mask[i] = before === 0 ? 255 : Math.min(255, Math.round((after * 255) / before));
  }
  return mask;
}
