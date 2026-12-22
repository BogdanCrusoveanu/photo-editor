import { expect, test } from 'vitest';
import { hexToHsva, hsvaToHex, parseHex } from '#lib/ui/color.ts';

test('parseHex normalizes', () => {
  expect(parseHex('F00')).toBe('#ff0000');
  expect(parseHex(' #AbCdEf ')).toBe('#abcdef');
  expect(parseHex('#11223344')).toBe('#11223344');
  expect(parseHex('#112233ff')).toBe('#112233');
  expect(parseHex('#12345')).toBeNull();
  expect(parseHex('red')).toBeNull();
});

test.each(['#000000', '#ffffff', '#ff0000', '#00ff00', '#0000ff', '#1c1f23', '#e5007d80'])(
  '%s survives a round trip',
  (hex) => {
    expect(hsvaToHex(hexToHsva(hex))).toBe(hex);
  }
);
