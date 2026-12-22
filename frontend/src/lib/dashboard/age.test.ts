import { describe, expect, it } from 'vitest';
import { ago } from './age.ts';

describe('ago', () => {
  const now = 1_800_000_000_000;
  const before = (seconds: number) => ago(now - seconds * 1000, now);

  it('counts in the largest whole unit', () => {
    expect(before(60)).toBe('1 minute ago');
    expect(before(2 * 3600 + 59 * 60)).toBe('2 hours ago');
    expect(before(86_400)).toBe('1 day ago');
    expect(before(15 * 86_400)).toBe('2 weeks ago');
    expect(before(90 * 86_400)).toBe('3 months ago');
    expect(before(800 * 86_400)).toBe('2 years ago');
  });

  it('says "just now" under a minute, and for a time ahead of the clock', () => {
    expect(before(59)).toBe('just now');
    expect(before(-500)).toBe('just now');
  });
});
