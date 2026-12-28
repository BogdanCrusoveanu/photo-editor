// Copy, cut, paste and duplicate of items. The first three are the browser's own events, so the
// system clipboard holds only the newest thing: a screenshot taken later replaces copied items.

import { z } from 'zod';
import { failure } from '#lib/dashboard/designs.svelte.ts';
import { rotatedBounds, uniteBoxes } from '#lib/doc/geometry.ts';
import {
  canDelete,
  duplicateItems,
  itemsOf,
  pasteItems,
  removeItems,
  setLock
} from '#lib/doc/ops.ts';
import { itemsSchema } from '#lib/doc/schema.ts';
import { photosIn } from '#lib/doc/photos.ts';
import { DOC_VERSION, type Item } from '#lib/doc/types.ts';
import { isInField } from './shortcuts.ts';
import type { EditorStore } from './store.svelte.ts';

export const ITEMS_TYPE = 'application/x-photo-editor+json';
/** How far a paste or a duplicate lands from its original, in design pixels. */
const STEP = 24;

const payloadSchema = z.object({
  version: z.literal(DOC_VERSION),
  /** New for every copy. */
  copy: z.string(),
  /** The design that the items were copied from. */
  design: z.string(),
  items: itemsSchema.min(1)
});
type Payload = z.infer<typeof payloadSchema>;

export type ItemClipboardOptions = {
  designId: string;
  report: (message: string, action?: { label: string; run: () => void }) => void;
  /** Asks the server. Rejects with an `ApiError` when it cannot tell. */
  hasPhoto: (assetId: string) => Promise<boolean>;
  /** Whether the photo was deleted while this design was open. */
  isGone: (assetId: string) => boolean;
  /** Resolves when no drag or other change is open. */
  untilFree: () => Promise<void>;
};

/** Whether the keys and the clipboard belong to a text, and not to the items. */
const isText = (target: EventTarget | null) =>
  isInField(target) || globalThis.getSelection?.()?.isCollapsed === false;

export class ItemClipboard {
  /** How often each copy has been pasted here. */
  private readonly pasted = new Map<string, number>();
  private closed = false;

  constructor(
    private readonly store: EditorStore,
    private readonly options: ItemClipboardOptions
  ) {}

  /** For when the design is closed: a paste that still waits adds nothing. */
  close() {
    this.closed = true;
  }

  copy(event: ClipboardEvent) {
    const { doc, selection } = this.store;
    this.write(event, itemsOf(doc, selection));
  }

  cut(event: ClipboardEvent) {
    const { doc, selection, live } = this.store;
    if (live) return;
    const items = itemsOf(doc, selection);
    const free = items.filter(canDelete);
    if (!this.write(event, free)) {
      if (items.length === 0 || isText(event.target)) return;
      const them = items.length > 1 ? 'them' : 'it';
      this.options.report(`Locked. Unlock ${them} to cut.`, {
        label: 'Unlock',
        run: () => this.store.commit('Unlock', (doc) => setLock(doc, selection, 'none'))
      });
      return;
    }
    const ids = free.map((item) => item.id);
    this.store.commit('Cut', (doc) => removeItems(doc, ids));
  }

  /** Whether the items went to the clipboard. */
  private write(event: ClipboardEvent, items: Item[]) {
    const data = event.clipboardData;
    if (!data || items.length === 0 || isText(event.target)) return false;
    const payload: Payload = {
      version: DOC_VERSION,
      copy: crypto.randomUUID(),
      design: this.options.designId,
      items
    };
    event.preventDefault();
    data.setData(ITEMS_TYPE, JSON.stringify(payload));
    return true;
  }

  /** Pastes copied items. False if the clipboard holds none, so that something else can be pasted. */
  paste(event: ClipboardEvent): boolean {
    const text = event.clipboardData?.getData(ITEMS_TYPE);
    if (!text || isInField(event.target)) return false;
    event.preventDefault();
    // In the middle of a drag it would end the drag.
    if (this.store.live) return true;
    const payload = read(text);
    if (!payload) this.options.report('What was copied could not be pasted.');
    else {
      // A paste ends adjusting a photo, also one that has to ask the server first.
      if (this.store.adjusting !== null) this.store.finish();
      void this.put(payload);
    }
    return true;
  }

  private async put({ copy, design, items }: Payload) {
    const here = design === this.options.designId;
    // What the design shows is there for sure.
    const shown = new Set(photosIn(this.store.doc));
    const unknown = [...new Set(photosIn({ items }))].filter((id) => !shown.has(id));
    const missing = new Set<string>();
    if (unknown.length > 0) {
      try {
        await Promise.all(
          unknown.map(async (id) => {
            if (!(await this.options.hasPhoto(id))) missing.add(id);
          })
        );
      } catch (error) {
        this.options.report(`Nothing was pasted. ${failure(error)}`);
        return;
      }
      await this.options.untilFree();
    }
    if (this.closed) return;

    const kept = items.filter((item) => {
      const [photo] = photosIn({ items: [item] });
      return photo === undefined || !(missing.has(photo) || this.options.isGone(photo));
    });
    const dropped = items.length - kept.length;
    if (dropped > 0) {
      const what = dropped > 1 ? `${dropped} photos were` : 'A photo was';
      const why = dropped > 1 ? 'they were' : 'it was';
      this.options.report(`${what} not pasted, because ${why} deleted.`);
    }
    if (kept.length === 0) return;

    const store = this.store;
    // Only a paste that adds something takes a step.
    const before = this.pasted.get(copy) ?? 0;
    this.pasted.set(copy, before + 1);
    // In another design they go to the centre, as one block.
    const box = uniteBoxes(kept.map(rotatedBounds))!;
    const dx = here ? STEP * (before + 1) : store.doc.width / 2 - (box.x + box.w / 2);
    const dy = here ? STEP * (before + 1) : store.doc.height / 2 - (box.y + box.h / 2);
    const extra = here ? 0 : STEP * before;
    let ids: string[] = [];
    store.commit('Paste', (doc) => {
      const result = pasteItems(doc, kept, (item) => ({
        x: item.x + dx + extra,
        y: item.y + dy + extra
      }));
      ids = result.ids;
      return result.doc;
    });
    store.selection = ids;
  }
}

function read(text: string): Payload | null {
  try {
    return payloadSchema.parse(JSON.parse(text));
  } catch {
    return null;
  }
}

type Duplicate = {
  ids: string[];
  /** One of the copies, which may be moved in front of or behind the others. */
  anchor: string;
  /** Where its original was. */
  x: number;
  y: number;
};

/** The last duplicate of each design. */
const duplicated = new WeakMap<EditorStore, Duplicate>();

/**
 * Duplicates the selection. A duplicate of the last duplicate lands as far from it as it was from its
 * own original, so moving one copy sets the spacing of the next ones.
 */
export function duplicateSelection(store: EditorStore) {
  const originals = itemsOf(store.doc, store.selection);
  if (originals.length === 0) return;
  const last = duplicated.get(store);
  const again =
    last?.ids.length === originals.length && originals.every((item) => last.ids.includes(item.id));
  const from = (again && originals.find((item) => item.id === last.anchor)) || originals[0]!;
  let dx = again ? from.x - last.x : STEP;
  let dy = again ? from.y - last.y : STEP;
  // A copy right on top of its original could not be seen.
  if (dx === 0 && dy === 0) dx = dy = STEP;

  let ids: string[] = [];
  store.commit('Duplicate', (doc) => {
    const result = duplicateItems(doc, store.selection, (item) => ({
      x: item.x + dx,
      y: item.y + dy
    }));
    ids = result.ids;
    return result.doc;
  });
  store.selection = ids;
  // The copies come in the order of their originals.
  const anchor = ids[originals.indexOf(from)]!;
  duplicated.set(store, { ids, anchor, x: from.x, y: from.y });
}
