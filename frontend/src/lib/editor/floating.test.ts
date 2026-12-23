import { expect, test } from 'vitest';
import { barPosition } from './floating.ts';

const bar = { width: 80, height: 40 };
const canvas = { width: 800, height: 600 };

test('sits above the selection, or below it when there is no room', () => {
  expect(barPosition({ x: 100, y: 200, w: 200, h: 100 }, bar, canvas)).toEqual({ x: 160, y: 116 });
  expect(barPosition({ x: 100, y: 20, w: 200, h: 100 }, bar, canvas)).toEqual({ x: 160, y: 164 });
});

test('stays on the canvas', () => {
  expect(barPosition({ x: -500, y: -100, w: 100, h: 900 }, bar, canvas)).toEqual({ x: 8, y: 8 });
  expect(barPosition({ x: 900, y: 900, w: 100, h: 100 }, bar, canvas)).toEqual({ x: 712, y: 552 });
});
