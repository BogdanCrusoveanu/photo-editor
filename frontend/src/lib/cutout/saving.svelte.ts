// Saving the open image to "My PNGs". A saved PNG never changes, so each save makes another one.

import { ApiError } from '#lib/api/client.ts';
import type { Asset } from '#lib/api/generated/Asset.ts';
import { cutName } from '#lib/doc/names.ts';
import { ExportError } from '#lib/editor/export/errors.ts';
import { nextName, saveCutout } from '#lib/library/cutouts.ts';
import type { CutoutSession } from './session.svelte.ts';

export type SavingOptions = {
  report: (message: string, isSaved: boolean) => void;
  /** For tests. */
  save?: (png: { png: Blob; name: string }) => Promise<Asset>;
  next?: (name: string) => Promise<string>;
};

export class Saving {
  readonly session: CutoutSession;
  busy = $state(false);
  readonly #options: SavingOptions;
  /** The name of the PNG that was saved last, and the step it was made after. */
  #saved = $state.raw<{ name: string; step: object | undefined } | null>(null);
  /** The name for the next one. */
  #next: Promise<string> | null = null;
  #suggested = '';
  #running: Promise<boolean> | null = null;

  /** `savedAs` is the name of the PNG that was opened, if it is one of "My PNGs". */
  constructor(session: CutoutSession, options: SavingOptions, savedAs?: string) {
    this.session = session;
    this.#options = options;
    if (savedAs !== undefined) this.#saved = { name: savedAs, step: session.lastStep };
  }

  /** Whether something was done since the image was opened or saved. */
  get dirty(): boolean {
    return this.session.isChanging || this.session.lastStep !== this.#saved?.step;
  }

  /** Keeps the name up with the picture. To be called when that or what is saved has changed. */
  follow() {
    const { dirty } = this;
    const saved = this.#saved;
    if (!saved) return;
    if (dirty) void this.#suggest();
    else if (this.#suggested && this.session.name === this.#suggested) {
      // Everything was undone, so this is the saved one again.
      this.session.name = saved.name;
      this.#suggested = '';
    }
  }

  /** Another name for another picture, unless the user has given it one. */
  async #suggest() {
    const saved = this.#saved;
    const isSame = () =>
      saved && saved === this.#saved && this.dirty && this.session.name === saved.name;
    if (!isSame() || this.#suggested) return;
    const next = await (this.#next ??= (this.#options.next ?? nextName)(saved!.name));
    if (isSame() && !this.#suggested) this.session.name = this.#suggested = next;
  }

  /** Resolves to whether the picture is saved. Reports what went wrong, except that it has no name. */
  save(make: () => Promise<Blob>): Promise<boolean> {
    this.#running ??= this.#save(make).finally(() => (this.#running = null));
    return this.#running;
  }

  async #save(make: () => Promise<Blob>): Promise<boolean> {
    const { session } = this;
    const { report, save = saveCutout } = this.#options;
    this.busy = true;
    try {
      session.commit();
      // First, because the user can clear the name or undo everything while this waits.
      await this.#suggest();
      if (!session.name.trim()) return false;
      if (!this.dirty && this.#saved?.name === session.name.trim()) {
        report('Already saved to My PNGs', true);
        return true;
      }
      const typed = session.name;
      const making = make();
      // The picture is made by now, and what is done from here on is not in it.
      const step = session.lastStep;
      const asset = await save({ png: await making, name: cutName(typed.trim()) });
      this.#saved = { name: asset.name, step };
      this.#next = null;
      this.#suggested = '';
      if (session.name === typed) session.name = asset.name;
      report('Saved to My PNGs', true);
      return true;
    } catch (error) {
      report(explain(error), false);
      return false;
    } finally {
      this.busy = false;
    }
  }
}

function explain(error: unknown): string {
  if (error instanceof ApiError && error.code === 'IMAGE_TOO_LARGE') {
    return 'This PNG has too many pixels to be saved. Choose a smaller size.';
  }
  if (error instanceof ApiError || error instanceof ExportError) return error.message;
  console.error(error);
  return 'The PNG could not be saved. Try again.';
}
