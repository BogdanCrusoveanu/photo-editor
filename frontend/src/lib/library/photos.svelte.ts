// The user's photos and PNGs, as the editor and the "My PNGs" page list, search and rename them.

import { ApiError, del, get, patch } from '#lib/api/client.ts';
import type { Asset } from '#lib/api/generated/Asset.ts';
import type { AssetKind } from '#lib/api/generated/AssetKind.ts';
import type { AssetPage } from '#lib/api/generated/AssetPage.ts';
import { failure } from '#lib/dashboard/designs.svelte.ts';
import { announce, onChange } from './changes.ts';

export const thumbnailUrl = (id: string) => `/api/assets/${encodeURIComponent(id)}/thumb`;

/** How long after the last key a search starts, in milliseconds. */
export const SEARCH_DELAY = 200;

/** `kind` is `null` for photos and PNGs. */
type Filter = { q: string; kind: AssetKind | null };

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
  #q = $state('');
  #kind = $state.raw<AssetKind | null>(null);
  #asked = $state('');
  /** What `items` is the answer to. */
  #shown = $state.raw() as Filter;
  /** What the server is deleting now. It must not be used any more. */
  #going = $state.raw<readonly string[]>([]);
  #timer: ReturnType<typeof setTimeout> | undefined;
  /** The number of the latest request. The answer to an earlier one is dropped. */
  #latest = 0;
  /** Added since the last first page was asked for, which may not have them. */
  #added: Asset[] = [];
  /** What was renamed, or `null` for deleted: an answer on its way can be from before. */
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- not shown
  readonly #changes = new Map<string, Asset | null>();

  constructor(kind: AssetKind | null = null, q = '') {
    this.#kind = kind;
    this.#q = this.#asked = q;
    this.#shown = this.#wanted;
  }

  /** What the search field says. */
  get q() {
    return this.#q;
  }

  get kind() {
    return this.#kind;
  }

  /** The search that was started last, a moment after the typing. */
  get asked() {
    return this.#asked;
  }

  /** The search and the kind that `items` is the answer to. */
  get shown(): Readonly<Filter> {
    return this.#shown;
  }

  /** Whether `items` is still the answer to an earlier search. */
  get stale(): boolean {
    const { q, kind } = this.#wanted;
    return this.loaded && (q !== this.#shown.q || kind !== this.#shown.kind);
  }

  get #wanted(): Filter {
    return { q: this.#q.trim(), kind: this.#kind };
  }

  isGoing(id: string): boolean {
    return this.#going.includes(id);
  }

  /** Searches once no more is typed. */
  search(q: string) {
    this.#q = q;
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => void this.#first(), SEARCH_DELAY);
  }

  /** Searches at once. */
  searchNow(q: string): Promise<void> {
    this.#q = q;
    return this.#first();
  }

  showKind(kind: AssetKind | null): Promise<void> {
    this.#kind = kind;
    return this.#first();
  }

  /** Loads the first page, or the next one. Also the way to try again. */
  async load(): Promise<void> {
    // Another search is on its way then.
    if (this.loading || this.stale) return;
    if (!this.loaded) await this.#first();
    else if (this.cursor !== null) await this.#ask(this.#shown, this.cursor);
  }

  /** Follows what is saved, renamed and deleted elsewhere. Returns a function that ends that. */
  listen(): () => void {
    const stop = onChange((change) => {
      if ('saved' in change) this.add(change.saved);
      else if ('renamed' in change) this.#renamed(change.renamed);
      else this.#deleted(change.deleted);
    });
    return () => {
      stop();
      clearTimeout(this.#timer);
    };
  }

  async #first(): Promise<void> {
    clearTimeout(this.#timer);
    const wanted = this.#wanted;
    this.#asked = wanted.q;
    if (this.loaded && !this.stale) {
      // Back at what is shown: whatever is on its way is not wanted any more.
      this.#latest++;
      this.loading = false;
      return;
    }
    await this.#ask(wanted, null);
  }

  async #ask(filter: Filter, cursor: string | null): Promise<void> {
    const mine = ++this.#latest;
    this.loading = true;
    this.error = '';
    const query = new URLSearchParams();
    if (filter.kind) query.set('kind', filter.kind);
    if (filter.q) query.set('q', filter.q);
    if (cursor !== null) query.set('cursor', cursor);
    try {
      const page = await get<AssetPage>(`/api/assets${query.size > 0 ? `?${query}` : ''}`);
      if (mine !== this.#latest) return;
      let before = this.items;
      if (cursor === null) {
        before = this.#added.filter((photo) => this.#fits(photo, filter));
        this.#added = [];
      }
      const arrived = page.items.flatMap((photo) => {
        const change = this.#changes.get(photo.id);
        return change === undefined ? photo : (change ?? []);
      });
      // One that was just uploaded can be here already.
      const isNew = ({ id }: Asset) => !before.some((photo) => photo.id === id);
      this.items = [...before, ...arrived.filter(isNew)];
      this.cursor = page.nextCursor;
      this.#shown = filter;
      this.loaded = true;
    } catch (error) {
      if (mine !== this.#latest) return;
      if (cursor === null) {
        // What is there answers another search.
        this.items = [];
        this.cursor = null;
        this.loaded = false;
      }
      this.error = failure(error);
    } finally {
      if (mine === this.#latest) this.loading = false;
    }
  }

  /** Whether a new one belongs in the list. Only the server knows how to search. */
  #fits(photo: Asset, { q, kind }: Filter) {
    return !q && (kind === null || photo.kind === kind);
  }

  /** One that was uploaded or saved. The same one a second time is the one that is here already. */
  add(photo: Asset) {
    const isHere = ({ id }: Asset) => id === photo.id;
    if (this.#changes.get(photo.id) === null) return;
    if ((!this.loaded || this.loading || this.stale) && !this.#added.some(isHere)) {
      this.#added = [photo, ...this.#added];
    }
    if (this.#fits(photo, this.#shown) && !this.items.some(isHere)) {
      this.items = [photo, ...this.items];
    }
  }

  /** The renamed one keeps its place, also if the search would no longer find it. */
  async rename(id: string, name: string): Promise<void> {
    const renamed = await patch<Asset>(`/api/assets/${encodeURIComponent(id)}`, { name });
    this.#renamed(renamed);
    announce({ renamed });
  }

  #renamed(renamed: Asset) {
    const swap = (photo: Asset) => (photo.id === renamed.id ? renamed : photo);
    this.#changes.set(renamed.id, renamed);
    this.items = this.items.map(swap);
    this.#added = this.#added.map(swap);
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
    this.#deleted(id);
    announce({ deleted: id });
  }

  #deleted(id: string) {
    const isOther = (photo: Asset) => photo.id !== id;
    this.#changes.set(id, null);
    this.items = this.items.filter(isOther);
    this.#added = this.#added.filter(isOther);
  }
}

/** Why it was not deleted, in words for the user. */
export function notDeleted({ name }: Asset, error: unknown): string {
  const used = error instanceof ApiError && error.code === 'ASSET_IN_USE';
  const advice = used ? ' You can delete it when no design uses it.' : '';
  return `“${name}” was not deleted. ${failure(error)}${advice}`;
}
