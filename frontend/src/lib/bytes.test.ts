import { expect, test } from 'vitest';
import { formatBytes } from './bytes.ts';

test('formats sizes in steps of 1024', () => {
  expect(formatBytes(0)).toBe('0 B');
  expect(formatBytes(1023)).toBe('1023 B');
  expect(formatBytes(1536)).toBe('1.5 KB');
  expect(formatBytes(1024 * 1024 - 1)).toBe('1 MB');
  expect(formatBytes(2048 * 1024 * 1024)).toBe('2 GB');
});
