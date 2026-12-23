import { describe, expect, it } from 'vitest';
import { fromPx, PRESETS, SHAPES, shapeChoice, shapeNames, toPx, DEFAULT_DPI } from './presets.ts';
import { shapeSchema } from './schema.ts';
import type { ShapeSpec } from './types.ts';

describe('units', () => {
  it('turns physical sizes into pixels', () => {
    expect(Math.round(toPx(5, 'cm', 300))).toBe(591);
    expect(Math.round(toPx(50, 'mm', 300))).toBe(591);
    expect(toPx(2, 'inch', 300)).toBe(600);
    expect(toPx(640, 'px', 300)).toBe(640);
  });

  it('turns pixels back', () => {
    for (const unit of ['px', 'cm', 'mm', 'inch'] as const) {
      expect(toPx(fromPx(1234, unit, 96), unit, 96)).toBeCloseTo(1234, 9);
    }
  });
});

describe('the name of a shape', () => {
  it('is the one it was made from, whatever its sliders say', () => {
    for (const { id, shape, oneSide } of SHAPES) {
      expect(shapeNames({ shape, w: 300, h: oneSide ? 300 : 200 })[0]).toBe(id);
    }
    const star = { kind: 'star', points: 9, inner: 0.7 } as const;
    expect(shapeNames({ shape: star, w: 1, h: 1 })).toEqual(['star']);
    expect(shapeNames({ shape: { kind: 'polygon', sides: 5 }, w: 1, h: 1 })).toEqual([]);
  });

  it('has a more exact one for equal sides', () => {
    const names = (shape: ShapeSpec) => shapeNames({ shape, w: 300, h: 300 });
    expect(names({ kind: 'rect', radius: 0 })).toEqual(['square', 'rectangle']);
    expect(names({ kind: 'rect', radius: 0.5 })).toEqual(['rounded']);
    expect(names({ kind: 'ellipse' })).toEqual(['circle', 'oval']);
  });
});

describe('presets', () => {
  it('have the promised sizes in pixels', () => {
    const sizes = PRESETS.map(({ label, width, height, unit }) => [
      label,
      Math.round(toPx(width, unit, DEFAULT_DPI)),
      Math.round(toPx(height, unit, DEFAULT_DPI))
    ]);
    expect(sizes).toEqual([
      ['Square post', 1080, 1080],
      ['Story', 1080, 1920],
      ['Wide', 1920, 1080],
      ['Profile circle', 800, 800],
      ['A4', 2480, 3508],
      ['Photo 10 × 15 cm', 1181, 1772],
      ['Round sticker 5 cm', 591, 591]
    ]);
  });

  it('give shapes with one side equal sides', () => {
    for (const preset of PRESETS) {
      if (shapeChoice(preset.shape).oneSide) expect(preset.width).toBe(preset.height);
    }
  });

  it('use shapes that a document accepts', () => {
    for (const { shape } of SHAPES) expect(shapeSchema.parse(shape)).toEqual(shape);
  });
});
