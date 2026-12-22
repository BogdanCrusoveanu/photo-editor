import { describe, expect, it } from 'vitest';
import { safeNext } from './next.ts';

describe('safeNext', () => {
  it('keeps a path of this app', () => {
    for (const path of ['/', '/account', '/design/1?zoom=2#top']) {
      expect(safeNext(path)).toBe(path);
    }
  });

  it('gives the dashboard for anything that leaves the app', () => {
    const bad = [
      null,
      '',
      'account',
      'https://evil.com',
      'javascript:alert(1)',
      '//evil.com',
      '/\\evil.com',
      '/\t/evil.com',
      '/\n/evil.com',
      '/..//evil.com',
      '/.//evil.com'
    ];
    for (const next of bad) expect(safeNext(next), JSON.stringify(next)).toBe('/');
  });
});
