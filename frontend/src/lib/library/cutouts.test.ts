import { afterEach, expect, test, vi } from 'vitest';
import { cutoutName, freeName, nextName } from './cutouts.ts';

afterEach(() => vi.unstubAllGlobals());

test('the next free name counts on from the name', () => {
  expect(freeName('Logo', ['Logo'])).toBe('Logo 2');
  expect(freeName('Logo', ['Logo', 'logo 2', 'Logo 4'])).toBe('Logo 3');
  expect(freeName('Logo 2', ['Logo 2'])).toBe('Logo 3');
  expect(freeName('2026', [])).toBe('2026 2');
});

test('names stay short enough for the server', () => {
  const long = 'ș'.repeat(120);
  expect([...freeName(long, [])]).toHaveLength(120);
  expect(freeName(long, []).endsWith(' 2')).toBe(true);
  expect([...cutoutName(long)]).toHaveLength(120);
});

test('the next name of a long one is found, although its end was cut off', async () => {
  const long = 'a'.repeat(120);
  const taken = [long, freeName(long, [])];
  vi.stubGlobal('fetch', async (path: string) => {
    const q = new URL(path, 'http://x').searchParams.get('q')!;
    const items = taken.filter((name) => name.includes(q)).map((name) => ({ name }));
    return new Response(JSON.stringify({ items, nextCursor: null }));
  });
  expect(await nextName(long)).toBe('a'.repeat(118) + ' 3');
});
