// The photos of one editor, loaded once each, see `editor-engine.md § Images`.

import type { PhotoSize } from '#lib/doc/geometry.ts';
import type { Adjust } from './adjust.ts';
import { AdjustedImages } from './adjusted.ts';

export type ImageState = 'loading' | 'ready' | 'failed';

/** What drawing needs from the cache. */
export interface ImageSource {
  /** The loaded photo, or `null` while it is not there. Asking starts the load. */
  get(assetId: string): HTMLImageElement | null;
  state(assetId: string): ImageState;
  /**
   * The photo of an item with these values, about `needed` pixels long, or `null` while there is
   * nothing adjusted to show. Without this, photos are drawn as they are.
   */
  adjusted?(
    itemId: string,
    assetId: string,
    image: HTMLImageElement,
    adjust: Adjust,
    needed: number
  ): CanvasImageSource | null;
}

/** A photo that the editor has already, such as one that was just added from a file. */
export type LocalImages = (assetId: string) => HTMLImageElement | null;

export const assetUrl = (assetId: string) => `/api/assets/${encodeURIComponent(assetId)}/file`;

export class ImageCache implements ImageSource {
  private entries = new Map<string, { image: HTMLImageElement; state: ImageState }>();

  private readonly adjustments = new AdjustedImages(() => this.onchange());

  constructor(
    /** A photo has arrived or failed, or is being tried again: draw again. */
    private readonly onchange: () => void,
    private readonly urlOf: (assetId: string) => string = assetUrl,
    private readonly local: LocalImages = () => null,
    private readonly createImage: () => HTMLImageElement = () => new Image()
  ) {}

  get(assetId: string) {
    const local = this.local(assetId);
    if (local) return local;
    const entry = this.entries.get(assetId) ?? this.load(assetId);
    return entry.state === 'ready' ? entry.image : null;
  }

  state(assetId: string): ImageState {
    if (this.local(assetId)) return 'ready';
    return this.entries.get(assetId)?.state ?? 'loading';
  }

  adjusted(
    itemId: string,
    assetId: string,
    image: HTMLImageElement,
    adjust: Adjust,
    needed: number
  ) {
    return this.adjustments.get(itemId, assetId, image, adjust, needed);
  }

  /** Lets go of the adjusted photos of items that the design no longer has. */
  keepAdjusted(itemIds: ReadonlySet<string>) {
    this.adjustments.keep(itemIds);
  }

  /** Its own size, or `null` while it is not there. */
  sizeOf(assetId: string): PhotoSize | null {
    const image = this.get(assetId);
    return image && { width: image.naturalWidth, height: image.naturalHeight };
  }

  /** Loads a photo again that failed. */
  retry(assetId: string) {
    if (this.state(assetId) !== 'failed') return;
    this.load(assetId);
    this.onchange();
  }

  destroy() {
    for (const { image } of this.entries.values()) image.onload = image.onerror = null;
    this.entries.clear();
    this.adjustments.destroy();
  }

  private load(assetId: string) {
    const image = this.createImage();
    const entry = { image, state: 'loading' as ImageState };
    this.entries.set(assetId, entry);
    const settle = (state: ImageState) => () => {
      entry.state = state;
      this.onchange();
    };
    // A picture without a size cannot be placed in a frame.
    image.onload = () => settle(image.naturalWidth && image.naturalHeight ? 'ready' : 'failed')();
    image.onerror = settle('failed');
    image.src = this.urlOf(assetId);
    return entry;
  }
}
