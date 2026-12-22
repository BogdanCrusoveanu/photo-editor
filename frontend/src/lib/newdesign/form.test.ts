import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PRESETS } from '#lib/doc/presets.ts';
import { parseDoc } from '#lib/doc/schema.ts';
import { NewDesign } from './form.svelte.ts';

const stored = new Map<string, string>();

beforeEach(() => {
  stored.clear();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => stored.set(key, value)
  });
});
afterEach(() => vi.unstubAllGlobals());

describe('a new design', () => {
  it('makes a 5 cm circle at 300 DPI', () => {
    const form = new NewDesign();
    form.setShape('circle');
    form.setUnit('cm');
    form.setWidth(5);
    expect(parseDoc(form.doc())).toMatchObject({
      width: 591,
      height: 591,
      dpi: 300,
      shape: { kind: 'ellipse' },
      lockRatio: true,
      background: { kind: 'none' }
    });
  });

  it('keeps the size between circle and oval, releasing only the lock', () => {
    const form = new NewDesign();
    form.setShape('circle');
    form.setWidth(700);
    const circle = form.doc();
    form.setShape('oval');
    expect(form.doc()).toEqual({ ...circle, lockRatio: false });
    form.setHeight(300);
    form.setShape('circle');
    expect(form.pixels).toEqual({ width: 700, height: 700 });
    expect(form.doc().lockRatio).toBe(true);
  });

  it('is white for squares and rectangles only, until one is picked', () => {
    const form = new NewDesign();
    expect(form.background).toBe('white');
    form.setShape('rectangle');
    expect(form.background).toBe('white');
    for (const shape of ['circle', 'rounded', 'oval', 'triangle', 'heart'] as const) {
      form.setShape(shape);
      expect(form.background).toBe('transparent');
    }
    form.picked = 'color';
    form.setShape('square');
    expect(form.doc().background).toEqual({ kind: 'solid', color: '#0b63ce' });
  });

  it('keeps the ratio when locked, also through a half-typed size', () => {
    const form = new NewDesign();
    form.setShape('rectangle');
    form.setWidth(1920);
    form.setHeight(1080);
    form.setLock(true);
    for (const typed of [0, 9, 96, 960]) form.setWidth(typed);
    expect(form.pixels).toEqual({ width: 960, height: 540 });
    form.setHeight(1080);
    expect(form.pixels).toEqual({ width: 1920, height: 1080 });
  });

  it('keeps the pixels when the unit changes', () => {
    const form = new NewDesign();
    for (const unit of ['cm', 'inch', 'mm', 'px'] as const) form.setUnit(unit);
    expect([form.width, form.height]).toEqual([1080, 1080]);
  });

  it.each([
    [15, 'At least 16 px'],
    [16, ''],
    [8000, ''],
    [8001, 'At most 8000 px']
  ])('checks a side of %i px', (side, error) => {
    const form = new NewDesign();
    form.setWidth(side);
    expect(form.error('width')).toBe(error);
    expect(form.valid).toBe(!error);
  });

  it('names a limit in the chosen unit, as a size that works', () => {
    const form = new NewDesign();
    form.setUnit('cm');
    for (const [typed, limit] of [
      [0.1, 0.14],
      [100, 67.73]
    ] as const) {
      form.setWidth(typed);
      expect(form.error('width')).toContain(`(${limit} cm at 300 DPI)`);
      form.setWidth(limit);
      expect(form.valid).toBe(true);
    }
  });

  it('marks the preset that is chosen', () => {
    const form = new NewDesign();
    for (const preset of PRESETS) {
      form.applyPreset(preset);
      expect(PRESETS.filter((other) => form.matches(other))).toEqual([preset]);
    }
  });

  it('starts from the last choice, and from the defaults if that is unreadable', () => {
    const form = new NewDesign();
    form.applyPreset(PRESETS.at(-1)!);
    form.picked = 'white';
    form.remember();
    expect(new NewDesign().doc()).toEqual(form.doc());

    stored.set('new-design', '{"shape":"blob"}');
    expect(new NewDesign().pixels).toEqual({ width: 1080, height: 1080 });
  });
});
