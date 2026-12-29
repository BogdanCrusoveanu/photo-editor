// The exported file: the design as PNG, JPEG or WebP, to download or to copy.

import type { DesignDoc } from '#lib/doc/types.ts';
import { renderDoc } from '../render/renderDoc.ts';
import { ExportError, sizeFailed } from './errors.ts';
import { withDpi } from './png.ts';

export const FORMATS = {
  png: { label: 'PNG', type: 'image/png', extension: 'png' },
  jpeg: { label: 'JPEG', type: 'image/jpeg', extension: 'jpg' },
  webp: { label: 'WebP', type: 'image/webp', extension: 'webp' }
} as const;

export type Format = keyof typeof FORMATS;

export type ExportOptions = {
  format: Format;
  /** Pixels of the file for each pixel of the design. */
  scale: number;
  /** 1 to 100, for JPEG and WebP. */
  quality?: number;
};

/** A browser that cannot write WebP writes a PNG instead. */
export function canWriteWebp() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1;
  return canvas.toDataURL('image/webp').startsWith('data:image/webp');
}

/**
 * A canvas that is larger than the browser allows stays blank, whatever is drawn on it, without an
 * error. So one pixel is painted and read back, which also tells it from a design that is empty.
 */
function isUsable(canvas: HTMLCanvasElement) {
  try {
    const ctx = canvas.getContext('2d');
    if (!ctx) return false;
    const x = canvas.width - 1;
    const y = canvas.height - 1;
    const before = ctx.getImageData(x, y, 1, 1);
    // Paint that has arrived says enough, and writing it back could shift a see-through colour.
    if (before.data[3]! > 0) return true;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#000000';
    ctx.fillRect(x, y, 1, 1);
    ctx.restore();
    const painted = ctx.getImageData(x, y, 1, 1).data[3] === 255;
    ctx.putImageData(before, x, y);
    return painted;
  } catch {
    return false;
  }
}

export async function exportImage(
  doc: DesignDoc,
  { format, scale, quality = 90 }: ExportOptions
): Promise<Blob> {
  const canvas = await renderDoc(doc, scale);
  try {
    if (!isUsable(canvas)) throw sizeFailed();
    if (format === 'jpeg') {
      // JPEG has no transparency: white goes behind everything.
      const ctx = canvas.getContext('2d')!;
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalCompositeOperation = 'destination-over';
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.restore();
    }
    const { type, label } = FORMATS[format];
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, type, quality / 100));
    if (!blob) throw sizeFailed();
    if (blob.type !== type) {
      throw new ExportError(`This browser cannot save ${label}. Choose another format.`);
    }
    return format === 'png' ? withDpi(blob, doc.dpi) : blob;
  } finally {
    // Gives the memory back now, not when the garbage is collected.
    canvas.width = canvas.height = 0;
  }
}

export function download(blob: Blob, name: string) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  // Not at once: some browsers read it only after the click has returned.
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}

/**
 * Puts a PNG of the design on the clipboard. Call it straight from a click: Safari allows the
 * clipboard only then, so it is given the promise of the image.
 */
export async function copyImage(doc: DesignDoc, scale: number): Promise<void> {
  if (typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write) {
    throw new ExportError('This browser cannot copy images. Download the file instead.');
  }
  let failure: unknown;
  const png = exportImage(doc, { format: 'png', scale });
  png.catch((error) => (failure = error));
  try {
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
  } catch (error) {
    // The clipboard says only that it got no image.
    await png.catch(() => {});
    if (failure) throw failure;
    console.error(error);
    throw new ExportError('The browser did not allow copying. Download the file instead.');
  }
}
