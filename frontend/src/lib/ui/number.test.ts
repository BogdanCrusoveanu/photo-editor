import { describe, expect, test } from 'vitest';
import { fitNumber, parseNumber } from '#lib/ui/number.ts';

describe('parseNumber', () => {
  test.each([
    ['12', 12],
    [' 12 ', 12],
    ['12,5', 12.5],
    ['.5', 0.5],
    ['-4', -4],
    ['1080/2', 540],
    ['100 + 20 * 2', 140],
    ['10-2-3', 5]
  ])('reads %j', (text, expected) => {
    expect(parseNumber(text)).toBe(expected);
  });

  test.each(['abc', '', '  ', '12a', '1 2', '1080/', '1/0', '1.2.3', '(2)', '2**3'])(
    'rejects %j',
    (text) => {
      expect(parseNumber(text)).toBeNull();
    }
  );

  test('accepts the unit suffix', () => {
    expect(parseNumber('12 px', 'px')).toBe(12);
    expect(parseNumber('45°', '°')).toBe(45);
    expect(parseNumber('50%', '%')).toBe(50);
    expect(parseNumber('12px')).toBeNull();
  });
});

describe('fitNumber', () => {
  test('keeps values inside the limits', () => {
    expect(fitNumber(5, { min: 16, max: 100 })).toBe(16);
    expect(fitNumber(500, { min: 16, max: 100 })).toBe(100);
    expect(fitNumber(50, { min: 16, max: 100 })).toBe(50);
  });

  test('rounds to the precision', () => {
    expect(fitNumber(1 / 3, {})).toBe(0.33);
    expect(fitNumber(2.5, { precision: 0 })).toBe(3);
  });
});
