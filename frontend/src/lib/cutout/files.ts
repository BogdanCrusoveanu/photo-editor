// Opening an image, and writing the picture out.

import { isUsable } from '#lib/editor/export/canvas.ts';
import { ExportError, sizeFailed } from '#lib/editor/export/errors.ts';
import type { Pixels, Size } from './compose.ts';
import { MAX_SOURCE_SIDE } from './session.svelte.ts';

export type Opened = {
  pixels: Pixels;
  name: string;
  /** Set when the image was larger than `MAX_SOURCE_SIDE`. */
  scaled: boolean;
  /** The file itself, if it is a PNG that was not scaled: it can be handed back as it is. */
  original: Blob | null;
};

/** The name to start with: that of the file, or "PNG 2026-12-22 10.15" for a pasted image. */
export function nameFor(fileName: string): string {
  const pasted = /^Pasted photo (\d{4}-\d\d-\d\d \d\d\.\d\d)\.\w+$/.exec(fileName);
  if (pasted) return `PNG ${pasted[1]}`;
  return fileName.replace(/\.[^.]+$/, '') || fileName;
}

/** The size at which an image is kept. */
export function sourceSize(width: number, height: number, maxSide = MAX_SOURCE_SIDE) {
  const scale = Math.min(1, maxSide / Math.max(width, height));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale))
  };
}

/** The image, scaled down if a side is longer than `maxSide`. */
export async function openImage(file: File, maxSide = MAX_SOURCE_SIDE): Promise<Opened> {
  const unreadable = new Error(
    'This file could not be opened as a photo. Choose a JPEG, PNG or WebP.'
  );
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw unreadable;
  }
  const canvas = document.createElement('canvas');
  try {
    const { width, height } = sourceSize(bitmap.width, bitmap.height, maxSide);
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw unreadable;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, 0, 0, width, height);
    // Some browsers allow no canvas as large as the largest photos.
    if (maxSide > MAX_SOURCE_SIDE && !isUsable(canvas)) return await openImage(file);
    const scaled = width !== bitmap.width || height !== bitmap.height;
    return {
      pixels: { width, height, data: ctx.getImageData(0, 0, width, height).data },
      name: nameFor(file.name),
      scaled,
      original: file.type === 'image/png' && !scaled ? file : null
    };
  } finally {
    bitmap.close();
    canvas.width = canvas.height = 0;
  }
}

/** The image at the size of another one, or `null` if it has other proportions. */
export async function openAs(file: Blob, { width, height }: Size): Promise<Pixels | null> {
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement('canvas');
  try {
    // Each side of a smaller copy was rounded to a whole pixel.
    const perPixel = width / bitmap.width;
    const off = Math.abs((bitmap.width * height) / bitmap.height - width);
    if (off > Math.max(1, perPixel) * (1 + width / height)) return null;
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, 0, 0, width, height);
    return { width, height, data: ctx.getImageData(0, 0, width, height).data };
  } finally {
    bitmap.close();
    canvas.width = canvas.height = 0;
  }
}

/** Puts the pixels on the canvas, which takes their size. */
export function paint(canvas: HTMLCanvasElement, { width, height, data }: Pixels) {
  // Setting a size, even the same one, throws the canvas away and makes a new one.
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  canvas.getContext('2d')?.putImageData(new ImageData(data, width, height), 0, 0);
}

/** Puts pixels on a part of the canvas, whose top left corner is at (x, y). */
export function paintPart(
  canvas: HTMLCanvasElement,
  { width, height, data }: Pixels,
  x: number,
  y: number
) {
  canvas.getContext('2d')?.putImageData(new ImageData(data, width, height), x, y);
}

/** The PNG. With `maxBytes` it gets as many pixels as fit into that, in the same proportions. */
export async function toPng(pixels: Pixels, maxBytes = Infinity): Promise<Blob> {
  const canvas = document.createElement('canvas');
  const small = document.createElement('canvas');
  const encoded = async (from: HTMLCanvasElement) => {
    if (!isUsable(from)) throw sizeFailed();
    const blob = await new Promise<Blob | null>((done) => from.toBlob(done, 'image/png'));
    if (!blob) throw sizeFailed();
    return blob;
  };
  try {
    paint(canvas, pixels);
    let blob = await encoded(canvas);
    let scale = 1;
    while (blob.size > maxBytes) {
      // The bytes go with the number of pixels, but fewer pixels are harder to compress.
      scale *= Math.min(0.9, Math.sqrt(maxBytes / blob.size) * 0.95);
      small.width = Math.max(1, Math.round(pixels.width * scale));
      small.height = Math.max(1, Math.round(pixels.height * scale));
      const ctx = small.getContext('2d');
      if (!ctx) throw sizeFailed();
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(canvas, 0, 0, small.width, small.height);
      blob = await encoded(small);
    }
    return blob;
  } catch (error) {
    if (error instanceof ExportError) throw error;
    console.error(error);
    throw sizeFailed();
  } finally {
    canvas.width = canvas.height = small.width = small.height = 0;
  }
}
