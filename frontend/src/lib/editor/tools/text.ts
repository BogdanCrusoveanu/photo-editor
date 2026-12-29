// Adding text, and keeping every text item as high as its lines.

import type { Point } from '#lib/doc/geometry.ts';
import { addItems } from '#lib/doc/ops.ts';
import { fitText, newText } from '#lib/doc/textItems.ts';
import type { Measure } from '#lib/doc/textLayout.ts';
import type { DesignDoc, TextItem } from '#lib/doc/types.ts';
import { ownFonts } from '#lib/fonts/own.svelte.ts';
import { cssFont, isFontReady, loadFont } from '#lib/fonts/registry.ts';
import type { EditorStore } from '../store.svelte.ts';

let context: CanvasRenderingContext2D | undefined;

/** How wide a line of this item is, in design pixels. */
function measureOf(item: TextItem): Measure {
  context ??= document.createElement('canvas').getContext('2d')!;
  const font = cssFont(item);
  return (text) => {
    context!.font = font;
    return context!.measureText(text).width;
  };
}

const isReady = ({ font, weight, italic, text }: TextItem) =>
  isFontReady(font, weight, italic, text);

/** `fitText` with the browser's measure. The item as it is while its font is on its way. */
export function fitTextItem(item: TextItem): TextItem {
  return isReady(item) ? fitText(item, measureOf(item)) : item;
}

/**
 * Has the store fit every text that an edit changes. One whose font is not there yet is fitted when
 * it arrives, without an undo step of its own. So are the texts of a font that the user adds. Returns
 * a function that stops the latter.
 */
export function fitTexts(store: EditorStore) {
  /** Items that could not be measured, wherever the history holds them. */
  const waiting = new WeakSet<TextItem>();
  /** How many loads of each font are still on their way. */
  const loading = new Map<string, number>();

  function change(doc: DesignDoc, fit: (item: TextItem) => TextItem): DesignDoc {
    let changed = false;
    const items = doc.items.map((item) => {
      if (item.kind !== 'text') return item;
      const next = fit(item);
      changed ||= next !== item;
      return next;
    });
    return changed ? { ...doc, items } : doc;
  }

  function later(item: TextItem) {
    waiting.add(item);
    const { font, weight, italic, text } = item;
    const face = cssFont({ ...item, size: 0 });
    loading.set(face, (loading.get(face) ?? 0) + 1);
    void loadFont(font, weight, italic, text).then(() => {
      // Each keystroke asks for the font. The last answer fits all of them.
      const left = loading.get(face)! - 1;
      loading.set(face, left);
      if (left > 0) return;
      // One object for each item, so that the documents of the history go on sharing it.
      const fitted = new Map<TextItem, TextItem>();
      store.rewrite((doc) =>
        change(doc, (item) => {
          if (!waiting.has(item) || !isReady(item)) return item;
          const next = fitted.get(item) ?? fitText(item, measureOf(item));
          fitted.set(item, next);
          return next;
        })
      );
    });
  }

  store.settle = (next, previous) => {
    if (next.items === previous.items) return next;
    const before = new Set(previous.items);
    return change(next, (item) => {
      if (before.has(item)) return item;
      const fitted = fitTextItem(item);
      if (!isReady(item)) later(item);
      return fitted;
    });
  };

  // Its texts were perhaps changed while another font stood in for it.
  return ownFonts.onchange((added) => {
    for (const item of store.doc.items) {
      if (item.kind === 'text' && item.font.source === 'own' && added.has(item.font.family)) {
        later(item);
      }
    }
  });
}

/** Adds a text around a point of the design, and lets the user type it. */
export function addText(store: EditorStore, at: Point) {
  store.finish();
  const item = newText(store.doc, at);
  store.tool = 'select';
  store.addAndEditText(item.id, (doc) => addItems(doc, [item]));
}
