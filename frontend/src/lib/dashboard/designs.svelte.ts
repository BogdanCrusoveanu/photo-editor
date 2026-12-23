// The list of designs on the dashboard, and the calls that change it.

import { ApiError, del, get, patch, post } from '#lib/api/client.ts';
import type { Design } from '#lib/api/generated/Design.ts';
import type { DesignPage } from '#lib/api/generated/DesignPage.ts';
import type { DesignSummary } from '#lib/api/generated/DesignSummary.ts';
import type { DesignDoc } from '#lib/doc/types.ts';

/** The message of a failed call. Anything else is a bug and is thrown on. */
export function failure(error: unknown): string {
  if (!(error instanceof ApiError)) throw error;
  return error.message;
}

export function createDesign(doc: DesignDoc, name = 'Untitled design'): Promise<Design> {
  return post<Design>('/api/designs', { name, doc });
}

export class DesignList {
  /** Last changed first, as far as they have been loaded. */
  items = $state.raw<DesignSummary[]>([]);
  /** `null` when there are no more to load. */
  cursor = $state.raw<string | null>(null);
  loading = $state(false);
  /** Why the last page did not arrive. */
  error = $state('');
  /** Whether the first page has arrived. */
  loaded = $state(false);

  /** Loads the first page, or the next one. Also the way to try again. */
  async load(): Promise<void> {
    if (this.loading || (this.loaded && this.cursor === null)) return;
    this.loading = true;
    this.error = '';
    try {
      const query = this.cursor === null ? '' : `?cursor=${encodeURIComponent(this.cursor)}`;
      const page = await get<DesignPage>(`/api/designs${query}`);
      // A design changed in another tab can come a second time.
      // eslint-disable-next-line svelte/prefer-svelte-reactivity -- not kept
      const known = new Set(this.items.map((design) => design.id));
      this.items = [...this.items, ...page.items.filter((design) => !known.has(design.id))];
      this.cursor = page.nextCursor;
      this.loaded = true;
    } catch (error) {
      this.error = failure(error);
    } finally {
      this.loading = false;
    }
  }

  /** The renamed design keeps its place, so that it does not jump away. */
  async rename(id: string, name: string): Promise<void> {
    const renamed = await patch<DesignSummary>(`/api/designs/${id}`, { name });
    this.items = this.items.map((design) => (design.id === id ? renamed : design));
  }

  /** The copy is the last changed, so it comes first. */
  async duplicate(id: string): Promise<DesignSummary> {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars -- taken out of the copy
    const { doc, ...copy } = await post<Design>(`/api/designs/${id}/duplicate`);
    this.items = [copy, ...this.items];
    return copy;
  }

  async remove(id: string): Promise<void> {
    try {
      await del(`/api/designs/${id}`);
    } catch (error) {
      // Already deleted, in another tab.
      if (!(error instanceof ApiError && error.code === 'NOT_FOUND')) throw error;
    }
    this.items = this.items.filter((design) => design.id !== id);
  }
}
