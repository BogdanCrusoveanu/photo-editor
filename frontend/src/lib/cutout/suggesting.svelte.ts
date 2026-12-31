// The suggestions for one image: the search for them, the one that is shown, and using it.

import { ApiError } from '#lib/api/client.ts';
import { cutoutAvailable, getMask } from './autoMask.ts';
import type { Pixels } from './compose.ts';
import { Scanner, type ScanRequest } from './scanner.ts';
import type { CutoutSession } from './session.svelte.ts';
import { alike, keepArea, type Found, type Suggestion } from './suggest.ts';

export type Item = Suggestion & { found: Found };

/** What the search asks others for. */
export type Sources = {
  scan: (request: ScanRequest, signal: AbortSignal) => Promise<Found | null>;
  available: () => Promise<boolean>;
  getMask: typeof getMask;
};

/** One for all images: they are looked at one after the other. */
const scanner = new Scanner();
const own: Sources = {
  scan: (request, signal) => scanner.scan(request, signal),
  available: cutoutAvailable,
  getMask
};

/** Images that were looked at by themselves: once is enough, also when one comes back. */
const looked = new WeakSet<Pixels>();

export class Suggesting {
  /** Whether anything of it is on the screen. */
  open = $state(false);
  searching = $state(false);
  items = $state.raw<Item[]>([]);
  #chosen = $state(0);
  /** The one that the pointer or the keyboard is at. */
  #pointed = $state<number | null>(null);
  #request: AbortController | null = null;
  /** Whether `items` is all there is. */
  #complete = false;
  readonly #session: CutoutSession;
  readonly #sources: Sources;

  constructor(session: CutoutSession, sources = own) {
    this.#session = session;
    this.#sources = sources;
  }

  /** Which one is on the image. */
  get shownIndex() {
    return this.#pointed ?? this.#chosen;
  }

  get shown(): Item | null {
    return this.open ? (this.items[this.shownIndex] ?? null) : null;
  }

  choose(index: number) {
    this.#chosen = index;
    // Also when the pointer still rests on another one.
    this.#pointed = null;
  }

  point(index: number | null) {
    this.#pointed = index;
  }

  /** Looks by itself, if this image was not looked at yet and nothing of it is cut out. */
  start(): Promise<void> | undefined {
    const { source, isCut } = this.#session;
    if (isCut || looked.has(source)) return;
    looked.add(source);
    return this.find();
  }

  /** Shows the suggestions, and looks for them if that was not done to the end. */
  async find() {
    this.close();
    this.#chosen = 0;
    this.open = true;
    if (this.#complete) return;
    this.items = [];
    this.searching = true;
    const request = (this.#request = new AbortController());
    const { signal } = request;
    const { source } = this.#session;
    const { width, height } = source;
    try {
      const own = await this.#sources.scan({ image: source }, signal);
      signal.throwIfAborted();
      if (own) this.#add(own);
      // Without a mask, the image is transparent already.
      if (own?.mask !== null && (await this.#sources.available())) {
        signal.throwIfAborted();
        const mask = (await this.#sources.getMask(source, signal)) as Uint8Array<ArrayBuffer>;
        const found = await this.#sources.scan({ mask, width, height }, signal);
        signal.throwIfAborted();
        if (found) this.#add(found);
      }
      signal.throwIfAborted();
      this.#complete = true;
    } catch (error) {
      if (signal.aborted) return;
      // No suggestion is no problem for the user. The next search tries again.
      if (!(error instanceof ApiError)) console.error(error);
    }
    this.searching = false;
    this.#request = null;
  }

  /** Puts them after those that are there, so that what is looked at stays. */
  #add(found: Found) {
    const before = this.items;
    const added = found.analysis.suggestions
      .filter((one) => !before.some((old) => alike(old, old.found.analysis, one, found.analysis)))
      .map((one) => {
        const taken = before.some(({ label }) => label === one.label);
        return { ...one, found, label: taken ? `Other ${one.label.toLowerCase()}` : one.label };
      });
    this.items = [...before, ...added];
  }

  /** Puts them away and stops looking. Changes nothing in the image. */
  close() {
    this.#request?.abort();
    this.#request = null;
    this.open = this.searching = false;
    this.#pointed = null;
  }

  /** Cuts out the one that is shown, in one step. Says whether that changed anything. */
  use(): boolean {
    const item = this.shown;
    if (!item) return false;
    this.close();
    const session = this.#session;
    const { use, box, found } = item;
    if (use.kind === 'shape') {
      const before = session.lastStep;
      session.change({ crop: box, shape: use.shape, shapeRatio: use.ratio, placement: null });
      return session.lastStep !== before;
    }
    const { width, height } = session.source;
    if (use.area !== null) return session.cutOut(keepArea(found, width, height, use.area));
    return found.mask !== null && session.cutOut(found.mask);
  }
}
