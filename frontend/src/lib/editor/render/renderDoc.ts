// The whole design on a canvas of its own, for export and thumbnails, see
// `editor-engine.md § Export`. It draws with the same nodes as the screen.

import { loadFontsOf } from '#lib/fonts/registry.ts';
import type { DesignDoc, PhotoItem } from '#lib/doc/types.ts';
import { adjustFailed, photoFailed } from '../export/errors.ts';
import { outputSize } from '../export/size.ts';
import { isNeutral } from './adjust.ts';
import { AdjustedImages } from './adjusted.ts';
import { assetUrl, type ImageSource } from './imageCache.ts';
import { createDesignGroup, createItemNode } from './items.ts';

type Filled = PhotoItem & { content: NonNullable<PhotoItem['content']> };

function load(url: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => (image.naturalWidth && image.naturalHeight ? resolve(image) : reject());
    image.onerror = () => reject();
    image.src = url;
  });
}

/**
 * Everything that the design shows, and nothing of the editor, `scale` pixels for each pixel of the
 * design. Outside the shape and where nothing is, it is transparent. Fails with an `ExportError`
 * rather than leaving a photo out.
 */
export async function renderDoc(doc: DesignDoc, scale: number): Promise<HTMLCanvasElement> {
  const photos = doc.items.filter(
    (item): item is Filled => item.visible && item.kind === 'photo' && item.content !== null
  );
  const images = new Map<string, HTMLImageElement>();
  const adjusted = new Map<string, ImageBitmap>();
  const adjustments = new AdjustedImages(() => {});
  const source: ImageSource = {
    get: (assetId) => images.get(assetId) ?? null,
    state: () => 'ready',
    adjusted: (itemId) => adjusted.get(itemId) ?? null
  };
  // A photo that is in several frames is loaded once.
  const loads = new Map<string, Promise<HTMLImageElement>>();
  try {
    await Promise.all([
      loadFontsOf(doc.items.filter((item) => item.visible)),
      ...photos.map(async ({ name, content: { assetId } }) => {
        let loading = loads.get(assetId);
        if (!loading) loads.set(assetId, (loading = load(assetUrl(assetId))));
        try {
          images.set(assetId, await loading);
        } catch {
          throw photoFailed(name);
        }
      })
    ]);
    // In full, and one after the other, which keeps less in memory at once.
    for (const { id, name, content, adjust } of photos) {
      if (isNeutral(adjust)) continue;
      const image = images.get(content.assetId)!;
      const bitmap = await adjustments.full(content.assetId, image, adjust);
      if (!bitmap) throw adjustFailed(name);
      adjusted.set(id, bitmap);
    }

    const { width, height } = outputSize(doc, scale);
    const group = createDesignGroup(() => doc);
    // Each side by itself, so that the design fills the rounded number of pixels to the edge.
    group.scale({ x: width / doc.width, y: height / doc.height });
    for (const item of doc.items) group.add(createItemNode(item, source, false));
    try {
      return group.toCanvas({ x: 0, y: 0, width, height, pixelRatio: 1 }) as HTMLCanvasElement;
    } finally {
      group.destroy();
    }
  } finally {
    adjustments.destroy();
    for (const bitmap of adjusted.values()) bitmap.close();
  }
}
