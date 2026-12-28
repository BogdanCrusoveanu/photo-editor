// What a slider, or a field that previews while it changes, does to the design.

import type { DesignDoc } from '#lib/doc/types.ts';
import type { ChangeEvents } from '#lib/ui/gesture.ts';
import type { EditorStore } from './store.svelte.ts';

/**
 * One undo step from the first move of a slider to its end, or a part of adjusting a photo while that
 * is open. `edit` always gets the design from before the slider moved. Create it once for each slider,
 * not in the markup: it remembers that design.
 */
export function sliding<T = number>(
  store: EditorStore,
  label: string,
  edit: (doc: DesignDoc, value: T) => DesignDoc
): Required<ChangeEvents<T>> {
  let start: DesignDoc | null = null;
  return {
    onpreview(value) {
      if (!start) {
        if (store.mode.kind === 'normal') store.begin(label);
        start = store.doc;
      }
      const from = start;
      store.preview(() => edit(from, value));
    },
    oncommit() {
      start = null;
      if (store.mode.kind === 'normal') store.end(label);
    },
    oncancel() {
      const from = start;
      start = null;
      if (store.mode.kind === 'normal') store.cancel();
      else if (from) store.preview(() => from);
    }
  };
}
