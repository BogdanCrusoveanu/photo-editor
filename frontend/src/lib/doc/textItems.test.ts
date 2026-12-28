import { describe, expect, test } from 'vitest';
import { createDoc, createPhoto, createShape, createText } from './create.ts';
import {
  colorsOf,
  fitText,
  newText,
  setFont,
  setOutline,
  setWeight,
  toggleBold,
  toggleItalic
} from './textItems.ts';
import type { DesignDoc, TextItem } from './types.ts';

const lora = { source: 'builtin', family: 'Lora' } as const;
const caveat = { source: 'builtin', family: 'Caveat' } as const;

const doc = (...items: DesignDoc['items']) => createDoc({ items });
const text = (options: Partial<Omit<TextItem, 'kind'>> = {}) => createText({ id: 't', ...options });
const item = (doc: DesignDoc) => doc.items[0] as TextItem;
const measure = (line: string) => line.length * 10;

describe('the edits of texts', () => {
  test('another font gets the nearest thickness that it has', () => {
    const next = setFont(doc(text({ weight: 900, italic: true })), ['t'], lora);
    expect(item(next)).toMatchObject({ font: lora, weight: 700, italic: true });
    expect(item(setFont(next, ['t'], caveat)).italic).toBe(false);
  });

  test('thickness stays inside what the font has', () => {
    expect(item(setWeight(doc(text({ font: lora })), ['t'], 100)).weight).toBe(400);
  });

  test('bold switches between usual and bold, or the nearest', () => {
    const bold = toggleBold(doc(text()), ['t']);
    expect(item(bold).weight).toBe(700);
    expect(item(toggleBold(bold, ['t'])).weight).toBe(400);
  });

  test('italic stays off for a font without it', () => {
    const before = doc(text({ font: caveat }));
    expect(toggleItalic(before, ['t'])).toBe(before);
    expect(item(toggleItalic(doc(text()), ['t'])).italic).toBe(true);
  });

  test('bold and italic do not count the locked texts', () => {
    const locked = createText({ id: 'l', lock: 'all' });
    const before = doc(text({ weight: 700, italic: true }), locked);
    expect(item(toggleBold(before, ['t', 'l'])).weight).toBe(400);
    expect(item(toggleItalic(before, ['t', 'l'])).italic).toBe(false);
  });

  test('the outline is at most 100 px, and other items keep their stroke', () => {
    const shape = createShape({ id: 's' });
    const next = setOutline(doc(text(), shape), ['t', 's'], { width: 500 });
    expect(item(next).stroke).toEqual({ width: 100, color: '#ffffff' });
    expect(next.items[1]).toBe(shape);
  });

  test('a locked text is left alone', () => {
    const before = doc(text({ lock: 'all' }));
    expect(setFont(before, ['t'], lora)).toBe(before);
  });
});

describe('the height of a text', () => {
  test('follows from its lines, under the same top edge', () => {
    const before = text({
      x: 100,
      y: 100,
      w: 100,
      h: 20,
      size: 20,
      lineHeight: 1,
      text: 'a\nb\nc'
    });
    expect(fitText(before, measure)).toMatchObject({ x: 100, y: 120, h: 60 });
    const fitted = fitText(before, measure);
    expect(fitText(fitted, measure)).toBe(fitted);
  });

  test('also when the text is turned', () => {
    const before = text({
      x: 100,
      y: 100,
      h: 20,
      size: 20,
      lineHeight: 1,
      rotation: 90,
      text: 'a\nb'
    });
    expect(fitText(before, measure)).toMatchObject({ x: 90, y: 100, h: 40 });
  });
});

test('a new text is sized after the design and lands on it', () => {
  const item = newText(createDoc({ width: 1500, height: 3000 }), { x: -50, y: 200 });
  expect(item).toMatchObject({ size: 100, w: 900, text: 'Text' });
  expect(item.x).toBeGreaterThanOrEqual(0);
});

test('the colours of a design, each once', () => {
  const colors = colorsOf(
    createDoc({
      background: { kind: 'linear', angle: 0, from: '#FFFFFF', to: '#000000' },
      items: [
        text({ color: '#ff0000', stroke: { width: 2, color: '#000000' } }),
        createPhoto({ stroke: { width: 0, color: '#123456' } })
      ]
    })
  );
  expect(colors).toEqual(['#ffffff', '#000000', '#ff0000']);
});
