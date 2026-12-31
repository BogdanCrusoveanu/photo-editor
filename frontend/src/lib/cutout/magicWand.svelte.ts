// What the wand is set to, and its clicks on the way to the worker and back.

import { toasts } from '#lib/ui/toasts.svelte.ts';
import { Selector, type WandRequest } from './selector.ts';
import type { CutoutSession } from './session.svelte.ts';
import { DEFAULT_TOLERANCE, type WandMode } from './wand.ts';

/** One click. Another tolerance does the same one again. */
type Click = { from: WandRequest['from']; contiguous: boolean; mode: WandMode };

export class MagicWand {
  tolerance = $state(DEFAULT_TOLERANCE);
  contiguous = $state(true);
  mode = $state<WandMode>('remove');
  /** Whether an answer is on its way. */
  busy = $state(false);
  /** The click that the slider repeats. */
  #click: Click | null = null;
  /** Whether the picture shows that click already. */
  #landed = $state(false);
  readonly #session: CutoutSession;
  readonly #selector: Selector;

  constructor(session: CutoutSession, selector = new Selector(session.source)) {
    this.#session = session;
    this.#selector = selector;
  }

  /** Whether a click is on its way of which nothing is seen yet. */
  get pending() {
    return this.busy && !this.#landed;
  }

  warmUp() {
    try {
      this.#selector.warmUp();
    } catch {
      // The first click tries again, and says so if it fails.
    }
  }

  clickAt(point: { x: number; y: number }, mode: WandMode) {
    return this.#start({ from: point, contiguous: this.contiguous, mode });
  }

  /** Removes the colour that all four corners have. */
  removeBackground() {
    const from = { corners: { ...this.#session.values.crop } };
    return this.#start({ from, contiguous: this.contiguous, mode: 'remove' });
  }

  /** Changes the tolerance, also of the last click if nothing else was done since. */
  setTolerance(tolerance: number) {
    this.tolerance = tolerance;
    const click = this.#click;
    if (click && (!this.#landed || this.#session.canReselect(click))) return this.#run(click);
  }

  /** Drops what is on its way. Says whether that was a click of which nothing is seen yet. */
  cancel(): boolean {
    if (!this.busy) return false;
    this.busy = false;
    this.#selector.cancel();
    if (this.#landed) return false;
    this.#click = null;
    return true;
  }

  destroy() {
    this.busy = false;
    this.#click = null;
    this.#selector.destroy();
  }

  #start(click: Click) {
    this.#click = click;
    this.#landed = false;
    return this.#run(click);
  }

  async #run(click: Click) {
    this.busy = true;
    const { from, contiguous, mode } = click;
    const options = { tolerance: this.tolerance, contiguous };
    const reply = await this.#selector.ask({ from, options });
    // A newer one is on its way, or it was cancelled.
    if (!reply) return;
    this.busy = false;
    if ('failed' in reply) {
      if (!this.#landed) this.#click = null;
      toasts.show('The colour could not be worked out. Try again.');
      return;
    }
    if (!reply.selection) {
      this.#click = null;
      toasts.show('The corners have different colours. Click on the background instead.');
      return;
    }
    // Undone or painted over meanwhile: then the click is over.
    if (this.#landed && !this.#session.canReselect(click)) return;
    this.#session.select(reply.selection, mode, click);
    this.#landed = true;
  }
}
