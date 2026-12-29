import { afterEach, describe, expect, test } from 'vitest';
import type { Font } from '#lib/api/generated/Font.ts';
import { setFont, toggleBold, toggleItalic } from '#lib/doc/textItems.ts';
import { createDoc, createText } from '#lib/doc/create.ts';
import type { TextItem } from '#lib/doc/types.ts';
import { findFont, ownFontsOf, useOwnFonts, weightsOf } from './catalog.ts';
import { cssFont } from './registry.ts';

const file = (family: string, weightMin: number, italic = false, weightMax = weightMin): Font => ({
  id: `${family}-${weightMin}-${italic}`,
  family,
  weightMin,
  weightMax,
  italic,
  byteSize: 1,
  createdAt: 1
});

const family = [file('Mine', 700), file('Mine', 400), file('Mine', 400, true)];
const ref = { source: 'own', family: 'Mine' } as const;

afterEach(() => useOwnFonts(() => []));

describe('the fonts of the user', () => {
  test('are one for each family, with the thicknesses of its files', () => {
    const [mine, other] = ownFontsOf([...family, file('Other', 100, false, 900)]);
    expect(mine).toMatchObject({ family: 'Mine', weights: [400, 700], italic: true });
    expect(weightsOf(mine!, true)).toEqual([400]);
    expect(other).toMatchObject({ weights: { min: 100, max: 900 }, italic: false });
  });

  test('offer no thickness that lies between the files', () => {
    const [gap] = ownFontsOf([file('Gap', 700), file('Gap', 100, false, 130)]);
    expect(gap!.weights).toEqual([100, 110, 120, 130, 700]);
    const [joined] = ownFontsOf([file('Joined', 400), file('Joined', 100, false, 400)]);
    expect(joined!.weights).toEqual({ min: 100, max: 400 });
  });

  test('a family of italic files only is drawn with them', () => {
    const [only] = ownFontsOf([file('Slant', 300, true)]);
    expect(only).toMatchObject({ weights: [300], italic: false });
  });

  test('never collide with a built-in one of the same name', () => {
    useOwnFonts(() => ownFontsOf([file('Inter', 500)]));
    expect(findFont({ source: 'own', family: 'Inter' })?.css).toBe('own:Inter');
    expect(findFont({ source: 'builtin', family: 'Inter' })?.css).toBe('Inter Variable');
  });

  test('a name with quotes is still one name in CSS', () => {
    useOwnFonts(() => ownFontsOf([file('A "B" \\ C', 400)]));
    const font = { source: 'own', family: 'A "B" \\ C' } as const;
    expect(cssFont({ font, size: 10, weight: 400, italic: false })).toBe(
      '400 10px "own:A \\"B\\" \\\\ C", sans-serif'
    );
  });

  test('bold and italic never ask for a file that is not there', () => {
    useOwnFonts(() => ownFontsOf(family));
    const text = createText({ x: 0, y: 0, w: 100, size: 20 });
    const doc = setFont(
      { ...createDoc({ width: 100, height: 100 }), items: [text] },
      [text.id],
      ref
    );
    const bold = toggleBold(doc, [text.id]);
    expect((bold.items[0] as TextItem).weight).toBe(700);
    // There is no bold italic.
    const slanted = toggleItalic(bold, [text.id]).items[0] as TextItem;
    expect(slanted).toMatchObject({ italic: true, weight: 400 });
  });
});
