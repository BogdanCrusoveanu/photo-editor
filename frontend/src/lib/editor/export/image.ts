// The exported file: the design as PNG, JPEG or WebP, to download or to copy.

import type { DesignDoc } from '#lib/doc/types.ts';
import { renderDoc } from '../render/renderDoc.ts';
import { isUsable } from './canvas.ts';
import { ExportError, sizeFailed } from './errors.ts';
import { withDpi } from './png.ts';
import { copyPng } from './save.ts';

export { download } from './save.ts';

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

/** Puts a PNG of the design on the clipboard. Call it straight from a click. */
export function copyImage(doc: DesignDoc, scale: number): Promise<void> {
  return copyPng(() => exportImage(doc, { format: 'png', scale }));
}
