import { expect, test } from 'vitest';
import { cutoutName } from '#lib/library/cutouts.ts';
import type { Pixels } from './compose.ts';
import { compose } from './compose.ts';
import { maskOf } from './finish.ts';
import { CutoutSession } from './session.svelte.ts';

const pixels = (alphas: number[]): Pixels => ({
  width: alphas.length,
  height: 1,
  data: new Uint8ClampedArray(alphas.flatMap((alpha) => [10, 20, 30, alpha]))
});

test('the mask of a finished cutout is what it kept of its original', () => {
  const mask = maskOf(pixels([255, 255, 255, 100, 100, 0]), pixels([255, 0, 128, 50, 100, 0]));
  expect([...mask!]).toEqual([255, 0, 128, 128, 255, 255]);
  expect(maskOf(pixels([255]), pixels([255, 255]))).toBeNull();
});

test('a session can start with a mask, which undo does not take away', () => {
  const mask = Uint8Array.from([255, 0, 0, 255]);
  const session = new CutoutSession(pixels([255, 255, 255, 255]), 'x', mask);
  const alphas = () => {
    const { data } = compose(session.input)!;
    return [data[3], data[7], data[11], data[15]];
  };
  expect(session.isCut).toBe(true);
  expect(session.untouched).toBe(false);
  expect(session.canUndo).toBe(false);
  expect(alphas()).toEqual([255, 0, 0, 255]);

  session.changeMask({ x: 1, y: 0, w: 2, h: 1 }, Uint8Array.from([255, 255]));
  expect(session.isCut).toBe(false);
  expect(alphas()).toEqual([255, 255, 255, 255]);
  session.undo();
  expect(session.isCut).toBe(true);
  expect(alphas()).toEqual([255, 0, 0, 255]);
});

test('the name of a cutout fits the limit of the server', () => {
  expect(cutoutName('Beach')).toBe('Beach cutout');
  expect([...cutoutName('😀'.repeat(120))]).toHaveLength(120);
  expect(cutoutName('😀'.repeat(120)).endsWith('😀 cutout')).toBe(true);
});
