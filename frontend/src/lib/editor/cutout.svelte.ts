// Removing the background of photos in the open design, and bringing it back. The photo in the design
// is swapped for a PNG of the same proportions, so its place and its frame stay as they are.

import { SvelteMap, SvelteSet } from 'svelte/reactivity';
import { ApiError, get, getImage } from '#lib/api/client.ts';
import type { Asset } from '#lib/api/generated/Asset.ts';
import { cutoutAvailable, getMask } from '#lib/cutout/autoMask.ts';
import { openImage as openPixels, toPng } from '#lib/cutout/files.ts';
import { finish } from '#lib/cutout/finish.ts';
import type { Point } from '#lib/doc/geometry.ts';
import { canEdit } from '#lib/doc/ops.ts';
import { photosIn, swapPhoto } from '#lib/doc/photos.ts';
import type { PhotoItem } from '#lib/doc/types.ts';
import { MAX_PHOTO_BYTES } from '#lib/intake/files.ts';
import { cutoutName, saveCutout, type NewCutout } from '#lib/library/cutouts.ts';
import { openImage } from './addPhotos.svelte.ts';
import type { EditedPhoto } from './editPhoto.ts';
import { ExportError } from './export/errors.ts';
import { assetUrl } from './render/imageCache.ts';
import type { EditorStore } from './store.svelte.ts';

type Progress = (fraction: number) => void;

/** What it takes to get there. Replaced in tests. */
export type CutoutSteps = {
  asset(id: string): Promise<Asset>;
  available(): Promise<boolean>;
  /** The photo without its background, in its full size. */
  cut(photo: Asset, signal: AbortSignal, onProgress: Progress): Promise<Blob>;
  save(cutout: NewCutout, signal: AbortSignal, onProgress: Progress): Promise<Asset>;
  /** The picture for the canvas. */
  image(assetId: string, png?: Blob): Promise<HTMLImageElement | null>;
};

export type CutoutOptions = {
  /** Resolves when no drag or other open change is going on. */
  untilFree: () => Promise<void>;
  report: (message: string, action?: { label: string; run: () => void }) => void;
  steps?: CutoutSteps;
};

const NOTHING_LEFT =
  'No subject was found in this photo, so its background was not removed. Use “Edit cutout” to erase it by hand.';

const assetPath = (id: string) => `/api/assets/${encodeURIComponent(id)}`;

/** Which part of the work each step is, for the ring. */
const LOADED = 0.15;
const MASKED = 0.6;
const MADE = 0.8;

const realSteps: CutoutSteps = {
  asset: (id) => get<Asset>(assetPath(id)),
  available: cutoutAvailable,
  async cut(photo, signal, onProgress) {
    const file = await getImage(assetUrl(photo.id), { signal });
    const { pixels } = await openPixels(
      new File([file], photo.name, { type: file.type }),
      Infinity
    );
    onProgress(LOADED);
    const mask = await getMask(pixels, signal);
    onProgress(MASKED);
    const picture = await finish({ source: pixels, mask }, signal);
    if (!picture) throw new ExportError(NOTHING_LEFT);
    return toPng(picture, MAX_PHOTO_BYTES);
  },
  save: (cutout, signal, onProgress) => saveCutout(cutout, { signal, onProgress }),
  image: async (assetId, png) => openImage(png ?? (await getImage(assetUrl(assetId))))
};

type Done = { asset: Asset; image: HTMLImageElement | null };

/** Making one PNG. All items with the same photo share it. */
class Job {
  progress = $state(0);
  readonly controller = new AbortController();
  result!: Promise<Done>;
}

type Work = { itemId: string; assetId: string; job: Job };

/** Where a ring shows: the centre of its photo, in design pixels. */
export type Working = Point & { itemId: string; name: string };

/** Nobody can use the result any more, so it is not saved. */
class Unneeded extends Error {}

const isNotFound = (error: unknown) => error instanceof ApiError && error.code === 'NOT_FOUND';

export class PhotoCutouts {
  /** Whether the server can remove backgrounds, as far as is known. */
  available = $state(true);

  #works = $state.raw<readonly Work[]>([]);
  /** What the server says about photos. `null` when it did not answer. */
  readonly #known = new SvelteMap<string, Asset | null>();
  /** The items whose background is being brought back. */
  readonly #restoring = new SvelteSet<string>();
  readonly #store: EditorStore;
  readonly #options: CutoutOptions;
  readonly #steps: CutoutSteps;
  // None of these is shown, so they do not have to be reactive.
  /* eslint-disable svelte/prefer-svelte-reactivity */
  readonly #asking = new Set<string>();
  readonly #jobs = new Map<string, Job>();
  /** The PNG of each photo, by the id of the photo. */
  readonly #results = new Map<string, Asset>();
  /** Made, but not saved yet: a failed upload needs no second request for the cutout. */
  readonly #pngs = new Map<string, Blob>();
  readonly #images = new Map<string, HTMLImageElement>();
  /* eslint-enable svelte/prefer-svelte-reactivity */
  #asked = false;
  #closed = false;

  constructor(store: EditorStore, options: CutoutOptions) {
    this.#store = store;
    this.#options = options;
    this.#steps = options.steps ?? realSteps;
  }

  readonly imageOf = (assetId: string) => this.#images.get(assetId) ?? null;

  /** The photos that are being worked on, where they are now. */
  get working(): Working[] {
    return this.#works.flatMap((work) => {
      const photo = this.#photo(work.itemId, work.assetId);
      if (!photo?.visible) return [];
      return { itemId: photo.id, name: photo.name, x: photo.x, y: photo.y };
    });
  }

  /** From 0 to 1. */
  progressOf(itemId: string): number {
    return this.#workOf(itemId)?.job.progress ?? 0;
  }

  /** Whether its background is being removed or restored. */
  isWorking(itemId: string): boolean {
    return this.#workOf(itemId) !== undefined || this.#restoring.has(itemId);
  }

  /** Whether it is known yet if the photo is a cutout, and of what. */
  isKnown(assetId: string): boolean {
    const source = this.#known.get(assetId)?.sourceAssetId;
    return this.#known.has(assetId) && (!source || this.#known.has(source));
  }

  isCutout(assetId: string): boolean {
    return this.#known.get(assetId)?.kind === 'cutout';
  }

  /**
   * Whether there is a photo with its background to go back to. A cutout can also be made from another
   * cutout, whose own original is gone.
   */
  hasOriginal(assetId: string): boolean {
    const source = this.#known.get(assetId)?.sourceAssetId;
    return !!source && this.#known.get(source)?.kind === 'upload';
  }

  /** Asks the server about a photo and its original, once. To be called when one is selected. */
  async learn(assetId: string): Promise<void> {
    if (!this.#asked) {
      this.#asked = true;
      void this.#steps.available().then((answer) => (this.available = answer));
    }
    await this.#ask(assetId);
    const source = this.#known.get(assetId)?.sourceAssetId;
    if (source) await this.#ask(source);
  }

  async #ask(assetId: string): Promise<void> {
    if (this.#known.get(assetId) || this.#asking.has(assetId)) return;
    this.#asking.add(assetId);
    try {
      this.#learned(assetId, await this.#steps.asset(assetId));
    } catch (error) {
      if (!(error instanceof ApiError)) console.error(error);
      this.#learned(assetId, null);
    } finally {
      this.#asking.delete(assetId);
    }
  }

  /** Swaps the photo for one without its background, as one undo step once that is there. */
  async remove(itemId: string): Promise<void> {
    const photo = this.#photo(itemId);
    if (!photo?.content || !canEdit(photo) || this.isWorking(itemId)) return;
    const { assetId } = photo.content;
    const work = { itemId, assetId, job: this.#jobOf(assetId) };
    this.#works = [...this.#works, work];
    const isWanted = () => this.#works.includes(work);
    try {
      const { asset } = await work.job.result;
      if (isWanted()) await this.#options.untilFree();
      if (!isWanted()) return;
      this.#end(work);
      // Deleted, replaced or locked by now: then nothing changes.
      if (this.#swap(itemId, assetId, asset.id, 'Remove background')) {
        this.#options.report('Background removed');
      }
    } catch (error) {
      if (!isWanted()) return;
      this.#end(work);
      // Nobody waits for it any more.
      const isGone = error instanceof Unneeded || !this.#photo(itemId, assetId);
      if (!isGone) this.#explain(error, itemId);
    } finally {
      this.#dropImages();
    }
  }

  cancel(itemId: string) {
    const work = this.#workOf(itemId);
    if (!work) return;
    this.#end(work);
    if (this.#works.some(({ job }) => job === work.job)) return;
    this.#jobs.delete(work.assetId);
    work.job.controller.abort();
  }

  /** Swaps a cutout for the photo that it was made from. */
  async restore(itemId: string): Promise<void> {
    if (this.isWorking(itemId)) return;
    this.#restoring.add(itemId);
    try {
      await this.#restore(itemId);
    } finally {
      this.#restoring.delete(itemId);
    }
  }

  async #restore(itemId: string): Promise<void> {
    const cutout = this.#photo(itemId)?.content?.assetId;
    const original = cutout && this.#known.get(cutout)?.sourceAssetId;
    if (!cutout || !original) return;
    try {
      // It may have been deleted elsewhere, and a design with a photo that is gone cannot be saved.
      this.#learned(original, await this.#steps.asset(original));
      if (!this.#images.has(original)) this.#keepImage(original, await this.#steps.image(original));
    } catch (error) {
      if (this.#closed) return;
      if (isNotFound(error)) {
        this.forget(original);
        this.#options.report('The original photo was deleted, so its background is gone.');
        return;
      }
      if (!(error instanceof ApiError)) console.error(error);
      this.#options.report(
        error instanceof ApiError ? error.message : 'The background could not be restored.',
        { label: 'Try again', run: () => void this.restore(itemId) }
      );
      return;
    }
    await this.#options.untilFree();
    if (this.#closed) return;
    if (this.#swap(itemId, cutout, original, 'Restore background')) {
      this.#options.report('Background restored');
    }
    this.#dropImages();
  }

  /** Takes over what was changed in the PNG creator. */
  apply({ itemId, from, to }: EditedPhoto) {
    this.#learned(to.id, to);
    void this.learn(to.id);
    if (this.#swap(itemId, from, to.id, 'Edit cutout')) this.#store.selection = [itemId];
    else {
      this.#options.report(
        'The edited cutout was not used, because the photo is locked or no longer in the design.'
      );
    }
  }

  /** To be called when a photo was deleted for good. */
  forget(assetId: string) {
    this.#works = this.#works.filter((work) => work.assetId !== assetId);
    this.#jobs.get(assetId)?.controller.abort();
    this.#jobs.delete(assetId);
    this.#images.delete(assetId);
    this.#results.delete(assetId);
    this.#pngs.delete(assetId);
    this.#known.delete(assetId);
    for (const [id, asset] of this.#known) {
      if (asset?.sourceAssetId === assetId) this.#learned(id, { ...asset, sourceAssetId: null });
    }
  }

  /** The design is closed. */
  close() {
    this.#closed = true;
    this.#works = [];
    for (const job of this.#jobs.values()) job.controller.abort();
    this.#jobs.clear();
  }

  /** The photo item, if it still shows this photo. */
  #photo(itemId: string, assetId?: string): PhotoItem | null {
    const item = this.#store.doc.items.find(({ id }) => id === itemId);
    if (item?.kind !== 'photo' || !item.content) return null;
    return assetId === undefined || item.content.assetId === assetId ? item : null;
  }

  #workOf(itemId: string) {
    return this.#works.find((work) => work.itemId === itemId && this.#photo(itemId, work.assetId));
  }

  #isNeeded(job: Job) {
    return this.#works.some((work) => {
      const photo = work.job === job && this.#photo(work.itemId, work.assetId);
      return photo && canEdit(photo);
    });
  }

  #end(work: Work) {
    this.#works = this.#works.filter((other) => other !== work);
  }

  /** Whether it could be done. */
  #swap(itemId: string, from: string, to: string, label: string): boolean {
    const before = this.#store.doc;
    this.#store.commit(label, (doc) => swapPhoto(doc, itemId, from, to));
    return this.#store.doc !== before;
  }

  #jobOf(assetId: string): Job {
    const running = this.#jobs.get(assetId);
    if (running) return running;
    const job = new Job();
    this.#jobs.set(assetId, job);
    job.result = this.#make(assetId, job).finally(() => {
      if (this.#jobs.get(assetId) === job) this.#jobs.delete(assetId);
    });
    return job;
  }

  async #make(assetId: string, job: Job): Promise<Done> {
    const { signal } = job.controller;
    const before = await this.#earlier(assetId);
    signal.throwIfAborted();
    if (before) return before;

    const photo = this.#known.get(assetId) ?? (await this.#steps.asset(assetId));
    signal.throwIfAborted();
    this.#learned(assetId, photo);
    if (photo.kind === 'cutout') {
      // It was not known when the button was pressed.
      void this.learn(assetId);
      throw new ExportError('The background of this photo is removed already.');
    }
    let png = this.#pngs.get(assetId);
    if (!png) {
      png = await this.#steps.cut(photo, signal, (part) => (job.progress = part));
      signal.throwIfAborted();
      this.#pngs.set(assetId, png);
    }
    // Deleted, replaced or locked meanwhile. The PNG is kept for another try, but not saved: it would
    // only fill the storage of the user.
    if (!this.#isNeeded(job)) throw new Unneeded();
    job.progress = MADE;
    const asset = await this.#steps.save(
      { png, name: cutoutName(photo.name), sourceAssetId: assetId },
      signal,
      (part) => (job.progress = MADE + (1 - MADE) * part)
    );
    // Also when it was given up at the last moment: it is saved, so another try can use it.
    this.#results.set(assetId, asset);
    this.#pngs.delete(assetId);
    signal.throwIfAborted();
    return this.#ready(asset, png);
  }

  /** The PNG that was made of this photo before, if it was not deleted since. */
  async #earlier(assetId: string): Promise<Done | null> {
    const result = this.#results.get(assetId);
    if (!result) return null;
    try {
      return await this.#ready(await this.#steps.asset(result.id));
    } catch (error) {
      if (!isNotFound(error)) throw error;
      this.#results.delete(assetId);
      return null;
    }
  }

  /** Loads the picture first, so that no moment shows the photo without one. */
  async #ready(asset: Asset, png?: Blob): Promise<Done> {
    this.#learned(asset.id, asset);
    const image = this.#images.get(asset.id) ?? (await this.#steps.image(asset.id, png));
    this.#keepImage(asset.id, image);
    return { asset, image };
  }

  #keepImage(assetId: string, image: HTMLImageElement | null) {
    if (image) this.#images.set(assetId, image);
  }

  #learned(assetId: string, asset: Asset | null) {
    this.#known.set(assetId, asset);
  }

  /** Lets go of the images that neither the design nor undo can show again. */
  #dropImages() {
    // What was made for another item is about to be shown.
    if (this.#works.length > 0) return;
    const used = this.#store.reachable.flatMap(photosIn);
    for (const id of this.#images.keys()) if (!used.includes(id)) this.#images.delete(id);
  }

  #explain(error: unknown, itemId: string) {
    const again = { label: 'Try again', run: () => void this.remove(itemId) };
    if (error instanceof ApiError) {
      if (error.code === 'CUTOUT_UNAVAILABLE') this.available = false;
      this.#options.report(
        `The background was not removed. ${error.message}`,
        this.available ? again : undefined
      );
    } else if (error instanceof ExportError) {
      this.#options.report(error.message);
    } else {
      console.error(error);
      this.#options.report('The background could not be removed.', again);
    }
  }
}
