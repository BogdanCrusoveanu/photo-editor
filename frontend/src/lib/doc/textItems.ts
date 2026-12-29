// The edits of text items. The height of one always follows from its lines, so whoever can measure
// text calls `fitText` after every edit.

import {
  boldWeight,
  findFont,
  fitWeight,
  fontFor,
  hasBold,
  isBold,
  regularWeight,
  type FontRef
} from '#lib/fonts/catalog.ts';
import { createText } from './create.ts';
import type { Point } from './geometry.ts';
import { canEdit, itemsOf, round, updateItems, type ItemPatch } from './ops.ts';
import { onDesign } from './photos.ts';
import { layoutText, type Measure } from './textLayout.ts';
import type { DesignDoc, Fill, Stroke, TextItem } from './types.ts';

export const MIN_SIZE = 4;
export const MAX_SIZE = 2000;
export const MAX_OUTLINE = 100;

/** A new text, as a share of the shorter side of the design. */
const SIZE_SHARE = 1 / 15;
const WIDTH_SHARE = 0.6;

export const clampSize = (size: number) => Math.min(MAX_SIZE, Math.max(MIN_SIZE, size));

/** A text that is added around a point of the design. */
export function newText(doc: DesignDoc, at: Point): TextItem {
  const size = clampSize(Math.round(Math.min(doc.width, doc.height) * SIZE_SHARE));
  const { x, y } = onDesign(doc, at);
  return createText({ x, y, size, w: Math.max(4, Math.round(doc.width * WIDTH_SHARE)) });
}

/**
 * The item as high as its lines, with its top edge where it was, also when it is turned. The same
 * item when it has that height already.
 */
export function fitText(item: TextItem, measure: Measure): TextItem {
  const h = Math.max(4, round(layoutText(measure, item).height));
  if (h === item.h) return item;
  const by = (h - item.h) / 2;
  const angle = (item.rotation * Math.PI) / 180;
  return {
    ...item,
    h,
    x: round(item.x - Math.sin(angle) * by),
    y: round(item.y + Math.cos(angle) * by)
  };
}

/** `updateItems` for the text items among them, which checks the locks. */
function updateTexts(doc: DesignDoc, ids: readonly string[], patch: (item: TextItem) => ItemPatch) {
  return updateItems(doc, ids, (item) => (item.kind === 'text' ? patch(item) : {}));
}

export const textsOf = (doc: DesignDoc, ids: readonly string[]) =>
  itemsOf(doc, ids).filter((item) => item.kind === 'text');

export const setText = (doc: DesignDoc, id: string, text: string) =>
  // A tab would jump in the editor, and be one space on the canvas.
  updateTexts(doc, [id], () => ({ text: text.replaceAll('\t', ' ') }));

/** Also gives each text the nearest thickness and style that the new font has. */
export function setFont(doc: DesignDoc, ids: readonly string[], { source, family }: FontRef) {
  const font = findFont({ source, family });
  if (!font) return doc;
  return updateTexts(doc, ids, (item) => ({
    font: { source, family },
    weight: fitWeight(font, item.weight, item.italic && font.italic),
    italic: item.italic && font.italic
  }));
}

export const setWeight = (doc: DesignDoc, ids: readonly string[], weight: number) =>
  updateTexts(doc, ids, (item) => ({
    weight: fitWeight(fontFor(item.font), weight, item.italic)
  }));

export const setTextStyle = (
  doc: DesignDoc,
  ids: readonly string[],
  style: Partial<Pick<TextItem, 'size' | 'align' | 'lineHeight' | 'color'>>
) => updateTexts(doc, ids, () => style);

export const setOutline = (
  doc: DesignDoc,
  ids: readonly string[],
  change: Partial<Stroke>
): DesignDoc =>
  updateTexts(doc, ids, (item) => {
    const stroke = { width: 0, color: '#ffffff', ...item.stroke, ...change };
    stroke.width = Math.min(MAX_OUTLINE, Math.max(0, stroke.width));
    return { stroke };
  });

/** Bold for all that have it, unless all of those are bold already. Locked texts do not count. */
export function toggleBold(doc: DesignDoc, ids: readonly string[]) {
  const able = textsOf(doc, ids).filter(
    (item) => canEdit(item) && hasBold(fontFor(item.font), item.italic)
  );
  const all = able.every((item) => isBold(fontFor(item.font), item.weight, item.italic));
  return updateTexts(doc, ids, (item) => {
    const font = fontFor(item.font);
    if (!hasBold(font, item.italic)) return {};
    return { weight: all ? regularWeight(font, item.italic) : boldWeight(font, item.italic) };
  });
}

/** Italic for all that have it, unless all of those are italic already. */
export function toggleItalic(doc: DesignDoc, ids: readonly string[]) {
  const able = textsOf(doc, ids).filter((item) => canEdit(item) && fontFor(item.font).italic);
  const italic = !able.every((item) => item.italic);
  return updateTexts(doc, ids, (item) => {
    const font = fontFor(item.font);
    return font.italic ? { italic, weight: fitWeight(font, item.weight, italic) } : {};
  });
}

const fillColors = (fill: Fill) =>
  fill.kind === 'solid' ? [fill.color] : fill.kind === 'linear' ? [fill.from, fill.to] : [];

/** Every colour that the design shows, each one once. */
export function colorsOf(doc: DesignDoc): string[] {
  const colors = [
    ...fillColors(doc.background),
    ...doc.items.flatMap((item) => [
      ...(item.kind === 'text' ? [item.color] : []),
      ...(item.kind === 'shape' ? fillColors(item.fill) : []),
      ...(item.stroke && item.stroke.width > 0 ? [item.stroke.color] : [])
    ])
  ];
  return [...new Set(colors.map((color) => color.toLowerCase()))];
}
