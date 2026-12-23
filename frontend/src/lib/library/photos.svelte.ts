// The user's uploaded photos, as the editor lists them.

import { ApiError, del, get } from '#lib/api/client.ts';
import type { Asset } from '#lib/api/generated/Asset.ts';
import type { AssetPage } from '#lib/api/generated/AssetPage.ts';
import { failure } from '#lib/dashboard/designs.svelte.ts';

export const thumbnailUrl = (id: string) => `/api/assets/${encodeURIComponent(id)}/thumb`;

export class PhotoLibrary {
  /** Newest first, as far as they have been loaded. */
  items = $state.raw<Asset[]>([]);
  /** `null` when there are no more to load. */
  cursor = $state.raw<string | null>(null);
  loading = $state(false);
  /** Why the last page did not arrive. */
  error = $state('');
  /** Whether the first page has arrived. */
  loaded = $state(false);
  /** What the server is deleting now. It must not be used any more. */
  #going = $state.raw<readonly string[]>([]);

  isGoing(id: string): boolean {
    return this.#going.includes(id);
  }

  /** Loads the first page, or the next one. Also the way to try again. */
  async load(): Promise<void> {
    if (this.loading || (this.loaded && this.cursor === null)) return;
    this.loading = true;
    this.error = '';
    try {
      const after = this.cursor === null ? '' : `&cursor=${encodeURIComponent(this.cursor)}`;
      const page = await get<AssetPage>(`/api/assets?kind=upload${after}`);
      // One that was just uploaded can be here already.
      const isNew = ({ id }: Asset) => !this.items.some((photo) => photo.id === id);
      this.items = [...this.items, ...page.items.filter(isNew)];
      this.cursor = page.nextCursor;
      this.loaded = true;
    } catch (error) {
      this.error = failure(error);
    } finally {
      this.loading = false;
    }
  }

  /** A photo that was uploaded. The same one a second time is the one that is here already. */
  add(photo: Asset) {
    if (!this.items.some(({ id }) => id === photo.id)) this.items = [photo, ...this.items];
  }

  /** Fails with `ASSET_IN_USE` while a saved design has the photo. */
  async remove(id: string): Promise<void> {
    this.#going = [...this.#going, id];
    try {
      await del(`/api/assets/${encodeURIComponent(id)}`);
    } catch (error) {
      // Already deleted, in another tab.
      if (!(error instanceof ApiError && error.code === 'NOT_FOUND')) throw error;
    } finally {
      this.#going = this.#going.filter((other) => other !== id);
    }
    this.items = this.items.filter((photo) => photo.id !== id);
  }
}
