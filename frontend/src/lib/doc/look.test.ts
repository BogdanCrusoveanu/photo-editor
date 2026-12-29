import { describe, expect, test } from 'vitest';
import { createDoc, createPhoto, createShape } from './create.ts';
import {
  applyLook,
  changeShadows,
  defaultShadow,
  fromShadow,
  lookOf,
  ORIGINAL,
  setAdjust,
  toShadow
} from './look.ts';

const photo = createPhoto({ adjust: { ...ORIGINAL, warmth: 10 } });
const locked = createPhoto({ lock: 'all' });
const shape = createShape();
const doc = createDoc({ items: [photo, locked, shape] });
const all = doc.items.map((item) => item.id);

describe('setAdjust', () => {
  test('changes the values it is given, of photos that can be edited', () => {
    const next = setAdjust(doc, all, { contrast: 20 });
    expect(next.items[0]).toMatchObject({ adjust: { ...ORIGINAL, warmth: 10, contrast: 20 } });
    expect(next.items[1]).toBe(locked);
    expect(next.items[2]).toBe(shape);
  });

  test('returns the same design when nothing changes', () => {
    expect(setAdjust(doc, all, { brightness: 0 })).toBe(doc);
  });
});

test('a look is taken from one photo and given to others', () => {
  const source = createPhoto({
    adjust: { ...ORIGINAL, saturation: -100 },
    stroke: { width: 4, color: '#ffffff' },
    shadow: { x: 1, y: 2, blur: 3, color: '#000000' },
    opacity: 0.5
  });
  const next = applyLook(doc, all, lookOf(source));
  expect(next.items[0]).toMatchObject({
    adjust: source.adjust,
    stroke: source.stroke,
    shadow: source.shadow,
    opacity: 1
  });
  expect(next.items[1]).toBe(locked);
  expect(next.items[2]).toBe(shape);
});

describe('shadow', () => {
  const settings = { distance: 10, angle: 90, blur: 5, color: '#102030', opacity: 0.4 };

  test('is stored as x and y, and read back', () => {
    const shadow = toShadow(settings);
    expect(shadow).toEqual({ x: 10, y: 0, blur: 5, color: '#10203066' });
    expect(fromShadow(shadow)).toEqual(settings);
  });

  test.each([0, 45, 135, 180, 270, 359])('keeps an angle of %i', (angle) => {
    expect(fromShadow(toShadow({ ...settings, angle })).angle).toBe(angle);
  });

  test('a colour without transparency is opaque', () => {
    expect(fromShadow({ x: 0, y: 0, blur: 0, color: '#000000' }).opacity).toBe(1);
  });

  test('a new one falls down and to the right', () => {
    const { x, y } = defaultShadow(doc);
    expect(x).toBeGreaterThan(0);
    expect(y).toBeGreaterThan(0);
  });
});

test('a shadow keeps its angle through a distance of 0', () => {
  const item = createPhoto({ shadow: toShadow({ ...fromShadow(defaultShadow(doc)), angle: 90 }) });
  const angles = new Map<string, number>();
  const flat = changeShadows(createDoc({ items: [item] }), [item.id], { distance: 0 }, angles);
  const back = changeShadows(flat, [item.id], { distance: 10 }, angles);
  expect(back.items[0]).toMatchObject({ shadow: { x: 10, y: 0 } });
});
