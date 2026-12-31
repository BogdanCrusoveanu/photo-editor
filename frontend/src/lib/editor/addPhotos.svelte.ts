// Photos on their way into the open design. They show at once, from the file, and the document gets
// them when they are uploaded, so that it never names a photo that the server does not have.

import type { Asset } from '#lib/api/generated/Asset.ts';
import type { Point } from '#lib/doc/geometry.ts';
import { addPhotos, photosIn, replacePhoto, type NewPhoto, type Spot } from '#lib/doc/photos.ts';
import { itemsAt } from '#lib/doc/pick.ts';
import type { DesignDoc } from '#lib/doc/types.ts';
import { OWN_DATA } from '#lib/intake/drop.ts';
import { checkPhoto } from '#lib/intake/files.ts';
import { UploadQueue, type UploadItem } from '#lib/intake/upload.svelte.ts';
import type { EditorStore } from './store.svelte.ts';

/** The kind of data of a photo that is dragged from the Photos panel. */
export const PHOTO_DRAG = `${OWN_DATA}photo`;

const DAMAGED = 'This file is damaged or not a photo. Choose another one.';

export type Target = ({ kind: 'add' } & Spot) | { kind: 'replace'; id: string };

/** Where a photo shows while it is uploaded: its centre, in design pixels. */
export type Arriving = Point & { id: number; name: string };

type Opened = { file: File; image: HTMLImageElement };
type Arrived = { asset: Asset; image: HTMLImageElement };
type Failure = { file: File; message: string; retryable: boolean };

/** Photos that were added together, and are one undo step. */
class Batch {
  photos = $state.raw<readonly (Opened & { id: number })[]>([]);
  target = $state.raw() as Target;

  constructor(target: Target) {
    this.target = target;
  }
}

export type PhotoAdderOptions = {
  /** The middle of what is on screen, in design pixels. */
  middle: () => Point;
  /** The server has a photo, whether it is used in the end or not. */
  onuploaded: (asset: Asset) => void;
  report: (message: string, action?: { label: string; run: () => void }) => void;
  /** For tests. */
  queue?: (onsettled: (item: UploadItem) => void) => UploadQueue;
  open?: (file: File) => Promise<HTMLImageElement | null>;
};

/** Reads a photo without the server. Resolves to `null` if the browser cannot. */
export function openImage(file: Blob): Promise<HTMLImageElement | null> {
  const url = URL.createObjectURL(file);
  return new Promise<HTMLImageElement | null>((resolve) => {
    const image = new Image();
    image.onload = () => resolve(image.naturalWidth && image.naturalHeight ? image : null);
    image.onerror = () => resolve(null);
    image.src = url;
  }).finally(() => URL.revokeObjectURL(url));
}

/** What a photo is called in a document that is only shown, never saved. */
const localId = (id: number) => `local:${id}`;

const toPhoto = ({ id, name, width, height }: Asset): NewPhoto => ({
  assetId: id,
  name,
  width,
  height
});

function place(doc: DesignDoc, target: Target, photos: readonly NewPhoto[]) {
  if (target.kind === 'add') return addPhotos(doc, photos, target);
  const [photo] = photos;
  const next = photo ? replacePhoto(doc, target.id, photo.assetId) : doc;
  // The frame can be locked or deleted by now.
  return { doc: next, ids: next === doc ? [] : [target.id] };
}

export class PhotoAdder {
  /** The photo that is being dragged from the Photos panel. */
  dragged: Asset | null = null;

  #batches = $state.raw<readonly Batch[]>([]);
  readonly #store: EditorStore;
  readonly #options: PhotoAdderOptions;
  readonly #queue: UploadQueue;
  readonly #open: (file: File) => Promise<HTMLImageElement | null>;
  // Neither is shown, so they do not have to be reactive.
  /* eslint-disable svelte/prefer-svelte-reactivity */
  /**
   * Photos from files, by their id and before that by `localId`. No need to load them again, for as
   * long as the design or undo can show them.
   */
  readonly #images = new Map<string, HTMLImageElement>();
  /** What to do when an upload ends. */
  readonly #ends = new Map<number, (item: UploadItem) => void>();
  /** Photos that were deleted for good. The server never uses their ids again. */
  readonly #gone = new Set<string>();
  /* eslint-enable svelte/prefer-svelte-reactivity */
  /** Who waits for a drag to end. */
  #held: (() => void)[] = [];

  constructor(store: EditorStore, options: PhotoAdderOptions) {
    this.#store = store;
    this.#options = options;
    this.#open = options.open ?? openImage;
    const onsettled = (item: UploadItem) => {
      this.#ends.get(item.id)?.(item);
      this.#ends.delete(item.id);
    };
    this.#queue = options.queue?.(onsettled) ?? new UploadQueue(onsettled);
  }

  /** Whether photos are on their way. */
  get busy(): boolean {
    return this.#batches.length > 0;
  }

  readonly imageOf = (assetId: string) => this.#images.get(assetId) ?? null;

  /** From 0 to 1, or `null` for a photo that has arrived and only waits for the others. */
  progressOf(id: number): number | null {
    const upload = this.#queue.items.find((upload) => upload.id === id);
    return upload && upload.state !== 'done' ? upload.progress : null;
  }

  /**
   * The design with the photos that are on their way, and where those are. Without their progress,
   * because each step of that would draw the whole design again.
   */
  get shown(): { doc: DesignDoc; arriving: Arriving[] } {
    let { doc } = this.#store;
    const arriving: Arriving[] = [];
    for (const { target, photos } of this.#batches) {
      const placed = place(
        doc,
        target,
        photos.map(({ id, file, image }) => ({
          assetId: localId(id),
          name: file.name,
          width: image.naturalWidth,
          height: image.naturalHeight
        }))
      );
      doc = placed.doc;
      photos.forEach(({ id, file }, i) => {
        const item = doc.items.find((item) => item.id === placed.ids[i]);
        if (item) arriving.push({ id, name: file.name, x: item.x, y: item.y });
      });
    }
    return { doc, arriving };
  }

  /** Where photos go that are dropped at a point of the design, or without one, just added. */
  targetAt(point: Point | null = null): Target {
    const { doc } = this.#store;
    const top = point && itemsAt(doc, point)[0];
    return {
      kind: 'add',
      at: point ?? this.#options.middle(),
      frame: top?.kind === 'photo' && !top.content ? top.id : null,
      fills: this.#isEmpty
    };
  }

  /** One that the server has already. A PNG goes on top, as filling the design would cut it off. */
  addAsset(asset: Asset, target = this.targetAt()) {
    const isPng = asset.kind === 'cutout' && target.kind === 'add';
    this.#put(isPng ? { ...target, onTop: true } : target, [toPhoto(asset)]);
  }

  /** Uploads the files, and then adds those that arrived as one undo step. */
  async addFiles(files: readonly File[], target = this.targetAt()): Promise<void> {
    if (files.length === 0) return;
    // At once, so that what is added next knows that the design is no longer empty.
    const batch = new Batch(target);
    this.#batches = [...this.#batches, batch];
    const isWanted = () => this.#batches.includes(batch);

    const { opened, refused } = await this.#openAll(files);
    if (!isWanted()) return;
    this.#explain(refused, target);

    const ids = this.#queue.uploadPhotos(opened.map(({ file }) => file));
    const photos = opened.map((photo, i) => ({ ...photo, id: ids[i]! }));
    for (const { id, image } of photos) this.#images.set(localId(id), image);
    batch.photos = photos;

    const { arrived, failed } = await this.#receive(batch);
    if (arrived.length > 0) await this.untilFree();
    if (isWanted()) {
      for (const { asset, image } of arrived) this.#images.set(asset.id, image);
      // Together, so that no moment shows the photos twice or not at all.
      this.#batches = this.#batches.filter((other) => other !== batch);
      this.#put(
        batch.target,
        arrived.map(({ asset }) => toPhoto(asset))
      );
      this.#passOn(batch.target);
      this.#explain(failed, batch.target);
    }
    for (const id of ids) this.#queue.dismiss(id);
    this.#dropImages();
  }

  cancel(id: number) {
    this.#queue.cancel(id);
  }

  /** Gives up everything that is on its way. */
  cancelAll() {
    this.#batches = [];
    this.#queue.cancelAll();
  }

  /**
   * To be called when a photo was deleted for good. It can still be on its way: the server answers the
   * upload of a file that it has with the photo that is there.
   */
  forget(assetId: string) {
    this.#gone.add(assetId);
    this.#images.delete(assetId);
  }

  /** Whether the photo was deleted for good, as far as `forget` was told. */
  isGone(assetId: string) {
    return this.#gone.has(assetId);
  }

  /** To be called when a drag on the canvas or another open change has ended. */
  release() {
    const held = this.#held;
    this.#held = [];
    for (const go of held) go();
  }

  /** Whether the next photo is the first one. */
  get #isEmpty() {
    return this.#store.doc.items.length === 0 && !this.busy;
  }

  async #openAll(files: readonly File[]) {
    const refused: Failure[] = [];
    const opened = await Promise.all(
      files.map(async (file): Promise<Opened | null> => {
        const problem = checkPhoto(file);
        const image = problem ? null : await this.#open(file);
        if (image) return { file, image };
        refused.push({ file, message: problem ?? DAMAGED, retryable: false });
        return null;
      })
    );
    return { opened: opened.filter((photo) => photo !== null), refused };
  }

  /** Waits for every upload of the batch. What does not arrive is no longer shown. */
  async #receive(batch: Batch) {
    const failed: Failure[] = [];
    const arrived = await Promise.all(
      batch.photos.map(async ({ id, file, image }): Promise<Arrived | null> => {
        const { asset, ...end } = await new Promise<UploadItem>((resolve) =>
          this.#ends.set(id, resolve)
        );
        if (asset) {
          if (!this.#gone.has(asset.id)) this.#options.onuploaded(asset);
          return { asset, image };
        }
        batch.photos = batch.photos.filter((photo) => photo.id !== id);
        if (end.state === 'failed') {
          failed.push({ file, message: end.error ?? '', retryable: end.retryable });
        }
        return null;
      })
    );
    return { arrived: arrived.filter((photo) => photo !== null), failed };
  }

  /** An edit in the middle of a drag would end the drag, so what arrives waits for it. */
  async untilFree() {
    while (this.#store.isChanging || this.#store.live) {
      await new Promise<void>((resolve) => this.#held.push(resolve));
    }
  }

  #put(target: Target, wanted: readonly NewPhoto[]) {
    const photos = wanted.filter(({ assetId }) => !this.#gone.has(assetId));
    if (photos.length < wanted.length) {
      this.#options.report('A photo was not added, because it was deleted in the meantime.');
    }
    if (photos.length === 0) return;
    const store = this.#store;
    if (target.kind === 'replace') {
      const frame = store.doc.items.find((item) => item.id === target.id);
      const isEmpty = frame?.kind === 'photo' && !frame.content;
      store.commit(
        isEmpty ? 'Add photo' : 'Replace photo',
        (doc) => place(doc, target, photos).doc
      );
      return;
    }
    let ids: string[] = [];
    store.commit(photos.length > 1 ? 'Add photos' : 'Add photo', (doc) => {
      const placed = place(doc, target, photos);
      ids = placed.ids;
      return placed.doc;
    });
    store.selection = ids;
  }

  /** If the photo that was to fill the design did not arrive, the next one does. */
  #passOn(target: Target) {
    const [next] = this.#batches;
    if (target.kind !== 'add' || !target.fills || next?.target.kind !== 'add') return;
    if (this.#store.doc.items.length === 0) next.target = { ...next.target, fills: true };
  }

  /** Lets go of the images that neither the design nor undo can show again. */
  #dropImages() {
    const used = this.#store.reachable.flatMap(photosIn);
    const waiting = this.#batches.flatMap(({ photos }) => photos.map(({ id }) => localId(id)));
    for (const id of this.#images.keys()) {
      if (!used.includes(id) && !waiting.includes(id)) this.#images.delete(id);
    }
  }

  /** One message for each reason, however many photos it is about. */
  #explain(failures: readonly Failure[], target: Target) {
    for (const [message, group] of Map.groupBy(failures, (failure) => failure.message)) {
      const names =
        group.length > 1 ? `${group.length} photos were` : `“${group[0]!.file.name}” was`;
      const again = group.filter(({ retryable }) => retryable).map(({ file }) => file);
      const run = () =>
        this.addFiles(again, target.kind === 'add' ? { ...target, fills: this.#isEmpty } : target);
      this.#options.report(
        `${names} not added. ${message}`,
        again.length > 0 ? { label: 'Try again', run } : undefined
      );
    }
  }
}
