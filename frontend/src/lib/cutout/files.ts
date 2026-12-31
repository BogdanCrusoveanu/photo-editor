// Opening an image, and writing the picture out.

import { isUsable } from '#lib/editor/export/canvas.ts';
import { ExportError, sizeFailed } from '#lib/editor/export/errors.ts';
import type { Pixels } from './compose.ts';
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
export function sourceSize(width: number, height: number) {
  const scale = Math.min(1, MAX_SOURCE_SIDE / Math.max(width, height));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale))
  };
}

export async function openImage(file: File): Promise<Opened> {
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
    const { width, height } = sourceSize(bitmap.width, bitmap.height);
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw unreadable;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, 0, 0, width, height);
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

export async function toPng(pixels: Pixels): Promise<Blob> {
  const canvas = document.createElement('canvas');
  try {
    paint(canvas, pixels);
    if (!isUsable(canvas)) throw sizeFailed();
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/png'));
    if (!blob) throw sizeFailed();
    return blob;
  } catch (error) {
    if (error instanceof ExportError) throw error;
    console.error(error);
    throw sizeFailed();
  } finally {
    canvas.width = canvas.height = 0;
  }
}
