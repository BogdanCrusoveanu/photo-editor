// Adjusts photos away from the page, so that sliders stay responsive.

import { adjustPixels } from './adjust.ts';
import type { AdjustReply, AdjustRequest } from './adjusted.ts';

const worker = self as unknown as {
  onmessage: (event: MessageEvent<AdjustRequest>) => void;
  postMessage(reply: AdjustReply, transfer?: Transferable[]): void;
};

/** The pixels of the last source that was to be kept: a slider asks for it again and again. */
let kept: { key: string; pixels: ImageData } | null = null;

function read(bitmap: ImageBitmap, width: number, height: number) {
  const ctx = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true })!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  return ctx.getImageData(0, 0, width, height);
}

worker.onmessage = async ({ data }) => {
  const { id, source, bitmap, keep, width, height, adjust } = data;
  try {
    let pixels = bitmap ? read(bitmap, width, height) : null;
    if (pixels && keep) kept = { key: source, pixels };
    pixels ??= kept?.key === source ? kept.pixels : null;
    if (!pixels) throw new Error('The source is gone.');
    const copy = new ImageData(new Uint8ClampedArray(pixels.data), width, height);
    adjustPixels(copy.data, adjust);
    const result = await createImageBitmap(copy);
    worker.postMessage({ id, result }, [result]);
  } catch {
    worker.postMessage({ id, result: null });
  }
};
