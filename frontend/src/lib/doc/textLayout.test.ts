import { describe, expect, test } from 'vitest';
import { layoutText } from './textLayout.ts';

const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
/** Every character is 10 wide, also one that is made of several code points. */
const measure = (text: string) => [...segmenter.segment(text)].length * 10;

const lay = (text: string, w = 100) => layoutText(measure, { text, w, size: 20, lineHeight: 1.5 });
const lines = (text: string, w?: number) => lay(text, w).lines.map((line) => line.text);

describe('layoutText', () => {
  test('wraps at the width and gives the height of the lines', () => {
    expect(lines('one two three four')).toEqual(['one two', 'three four']);
    expect(lay('one two three four').height).toBe(2 * 20 * 1.5);
  });

  test('splits a word that is longer than a line', () => {
    expect(lines('abcdefghijklmnopqrstuvwxy')).toEqual(['abcdefghij', 'klmnopqrst', 'uvwxy']);
    // It starts on a line of its own, and what follows it goes on where it ended.
    expect(lines('hi abcdefghijkl yo')).toEqual(['hi', 'abcdefghij', 'kl yo']);
  });

  test('keeps several spaces, which never start a line of their own after a word', () => {
    expect(lines('a    b')).toEqual(['a    b']);
    expect(lines('abcdefgh        ij')).toEqual(['abcdefgh', 'ij']);
    expect(lines('  indented')).toEqual(['  indented']);
    // They hang over the edge and do not count.
    expect(lay('abc          ').lines).toEqual([{ text: 'abc', width: 30, rtl: false }]);
  });

  test('keeps manual line breaks and empty lines', () => {
    expect(lines('a\n\nb\r\nc\n')).toEqual(['a', '', 'b', 'c', '']);
    expect(lines('')).toEqual(['']);
    expect(lay('').height).toBe(30);
  });

  test('breaks after a hyphen, and between Chinese characters', () => {
    expect(lines('well-known fact', 60)).toEqual(['well-', 'known', 'fact']);
    expect(lines('中文中文中文', 40)).toEqual(['中文中文', '中文']);
  });

  test('takes Romanian and other accented letters as one character each', () => {
    expect(lines('ăâîșț ĂÂÎȘȚ', 50)).toEqual(['ăâîșț', 'ĂÂÎȘȚ']);
    // Also when the accent is a code point of its own.
    const accented = 'e\u0301';
    expect(lines(accented.repeat(3), 20)).toEqual([accented.repeat(2), accented]);
  });

  test('never splits an emoji', () => {
    const family = '👨‍👩‍👧‍👦';
    expect(lines(family.repeat(3), 20)).toEqual([family + family, family]);
    expect(lines('🇷🇴🇷🇴', 10)).toEqual(['🇷🇴', '🇷🇴']);
  });

  test('wraps Arabic by its words, and says that it reads from right to left', () => {
    const { lines } = lay('مرحبا بالعالم العربي');
    expect(lines.map((line) => line.text)).toEqual(['مرحبا', 'بالعالم', 'العربي']);
    expect(lines.every((line) => line.rtl)).toBe(true);
    expect(lay('12 abc مرحبا').lines[0]!.rtl).toBe(false);
  });

  test('a box that is narrower than a character has one on each line', () => {
    expect(lines('abc', 4)).toEqual(['a', 'b', 'c']);
  });
});
