import { describe, expect, test } from 'vitest';
import { createDoc, createPhoto, createShape, createText } from './create.ts';
import { PRESETS, shapeChoice } from './presets.ts';
import {
  applyPreset,
  backgroundAs,
  designShapeName,
  resizeDoc,
  setBackground,
  setDesignShape,
  setDesignSide
} from './resizeDoc.ts';
import { parseDoc } from './schema.ts';

const shadow = { x: 10, y: -20, blur: 30, color: '#000000' };
const stroke = { width: 8, color: '#000000' };
const content = { assetId: 'a', fit: 'cover' as const, zoom: 2, panX: 0.5, panY: -1 };

/** A photo that fills the design, a shape off its centre that is locked, and a text. */
const sample = () =>
  createDoc({
    width: 1000,
    height: 1000,
    items: [
      createPhoto({ x: 500, y: 500, w: 1000, h: 1000, content }),
      createShape({ x: 200, y: 700, w: 300, h: 100, lock: 'all', stroke, shadow, rotation: 30 }),
      createText({ x: 600, y: 100, w: 400, h: 120, size: 100, stroke, shadow })
    ]
  });

describe('resizeDoc', () => {
  test('scaling to half halves everything, and doubling gives the start values', () => {
    const doc = sample();
    const half = resizeDoc(doc, { width: 500, height: 500 }, 'scale');

    expect(half).toMatchObject({ width: 500, height: 500 });
    expect(half.items[0]).toMatchObject({ x: 250, y: 250, w: 500, h: 500, content });
    expect(half.items[1]).toMatchObject({
      x: 100,
      y: 350,
      w: 150,
      h: 50,
      rotation: 30,
      stroke: { width: 4 },
      shadow: { x: 5, y: -10, blur: 15 }
    });
    expect(half.items[2]).toMatchObject({ x: 300, y: 50, w: 200, h: 60, size: 50 });
    expect(resizeDoc(half, { width: 1000, height: 1000 }, 'scale')).toEqual(doc);
  });

  test('keeping leaves every item as far from the centre, with its own size', () => {
    const doc = sample();
    const next = resizeDoc(doc, { width: 2000, height: 600 }, 'keep');

    expect(next.items[1]).toMatchObject({ x: 700, y: 500, w: 300, h: 100, stroke, shadow });
    expect(next.items[2]).toMatchObject({ x: 1100, y: -100, size: 100 });
    expect(parseDoc(next)).toEqual(next);
  });

  test.each(['keep', 'scale'] as const)('what fills the design still does (%s)', (mode) => {
    const onSide = createShape({ x: 500, y: 500, w: 1000, h: 1000, rotation: 90 });
    const doc = { ...sample(), items: [sample().items[0]!, onSide] };
    const next = resizeDoc(doc, { width: 1600, height: 400 }, mode);

    expect(next.items[0]).toMatchObject({ x: 800, y: 200, w: 1600, h: 400 });
    expect(next.items[1]).toMatchObject({ x: 800, y: 200, w: 400, h: 1600, rotation: 90 });
  });

  test('the size stays inside the limits, and the same size changes nothing', () => {
    const doc = sample();
    expect(resizeDoc(doc, { width: 1, height: 90000 }, 'keep')).toMatchObject({
      width: 16,
      height: 8000
    });
    expect(resizeDoc(doc, { width: 1000.2, height: 1000 }, 'scale')).toBe(doc);
    expect(resizeDoc(doc, { width: NaN, height: 500 }, 'scale')).toBe(doc);
    expect(setDesignSide(doc, 'width', NaN, 'keep')).toBe(doc);
  });

  test('scaling also scales the gap and padding of a collage', () => {
    const doc = { ...sample(), collage: { layoutId: 'grid', gap: 20, padding: 40 } };
    const size = { width: 500, height: 500 };
    expect(resizeDoc(doc, size, 'scale').collage).toMatchObject({ gap: 10, padding: 20 });
    expect(resizeDoc(doc, size, 'keep').collage).toEqual(doc.collage);
  });
});

describe('setDesignSide', () => {
  test('with the ratio locked the other side follows, within the limits', () => {
    const doc = createDoc({ width: 2000, height: 1000, lockRatio: true });
    expect(setDesignSide(doc, 'width', 500, 'keep')).toMatchObject({ width: 500, height: 250 });
    expect(setDesignSide(doc, 'height', 8000, 'keep')).toMatchObject({
      width: 8000,
      height: 4000
    });
    expect(setDesignSide(doc, 'width', 16, 'keep')).toMatchObject({ width: 32, height: 16 });
  });

  test('at a limit the locked ratio is not rounded past it', () => {
    const doc = createDoc({ width: 100, height: 300, lockRatio: true });
    expect(setDesignSide(doc, 'width', 5000, 'keep')).toMatchObject({ width: 2666, height: 7998 });
  });

  test('without the lock the other side stays', () => {
    const doc = createDoc({ width: 2000, height: 1000 });
    expect(setDesignSide(doc, 'width', 500, 'keep')).toMatchObject({ width: 500, height: 1000 });
  });
});

describe('setDesignShape', () => {
  const rectangle = () => createDoc({ width: 1600, height: 900, items: sample().items.slice(1) });

  test('a circle takes the shorter side, and locks the ratio', () => {
    const next = setDesignShape(rectangle(), shapeChoice('circle'), 'keep');
    expect(next).toMatchObject({
      width: 900,
      height: 900,
      shape: { kind: 'ellipse' },
      lockRatio: true
    });
    expect(designShapeName(next)).toBe('circle');
  });

  test('a square that becomes a rectangle is free again', () => {
    const next = setDesignShape(createDoc(), shapeChoice('rectangle'), 'keep');
    expect(next.lockRatio).toBe(false);
    expect(designShapeName(next)).toBe('rectangle');
  });

  test('a locked ratio of two sides stays with another shape', () => {
    const doc = createDoc({ width: 1600, height: 900, lockRatio: true });
    expect(setDesignShape(doc, shapeChoice('oval'), 'keep').lockRatio).toBe(true);
  });

  test('also with equal sides, if the shape is no square or circle', () => {
    const shape = shapeChoice('heart').shape;
    const doc = createDoc({ width: 1000, height: 1000, shape, lockRatio: true });
    expect(setDesignShape(doc, shapeChoice('star'), 'keep').lockRatio).toBe(true);
  });
});

test('a preset for paper sets size, shape and DPI', () => {
  const sticker = PRESETS.find((preset) => preset.shape === 'circle' && preset.unit === 'cm')!;
  expect(applyPreset({ ...sample(), dpi: 72 }, sticker, 'scale')).toMatchObject({
    width: 591,
    height: 591,
    dpi: 300,
    shape: { kind: 'ellipse' },
    lockRatio: true
  });
});

test('a preset in pixels leaves the DPI', () => {
  const story = PRESETS.find((preset) => preset.label === 'Story')!;
  expect(applyPreset({ ...sample(), dpi: 72 }, story, 'keep').dpi).toBe(72);
});

test('a gradient from the default blue ends in white', () => {
  const blue = { kind: 'solid', color: '#0B63CEff' } as const;
  expect(backgroundAs(blue, 'linear')).toMatchObject({ to: '#ffffff' });
});

test('a background keeps its colour when its kind changes', () => {
  const solid = { kind: 'solid', color: '#123456' } as const;
  const linear = backgroundAs(solid, 'linear');
  expect(linear).toMatchObject({ kind: 'linear', from: '#123456' });
  expect(backgroundAs(linear, 'solid')).toEqual(solid);

  const doc = createDoc();
  expect(setBackground(doc, { kind: 'solid', color: '#ffffff' })).toBe(doc);
  expect(parseDoc(setBackground(doc, linear)).background).toEqual(linear);
});
