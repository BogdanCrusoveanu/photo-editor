import { expect, test } from 'vitest';
import { fileName } from './fileName.ts';

test.each([
  ['Summer: 2026 / "best" <of>?*|\\', 'Summer 2026 best of'],
  ['  .hidden..  ', 'hidden'],
  ['tab\there\u0000', 'tab here'],
  ['Ană și Ștefan 🎉', 'Ană și Ștefan 🎉'],
  ['CON', '_CON'],
  ['nul.final', '_nul.final'],
  ['console', 'console'],
  ['///', 'design'],
  ['', 'design']
])('the file name of %j', (name, expected) => {
  expect(fileName(name)).toBe(expected);
});

test('a long name is cut between characters', () => {
  expect(fileName('🎉'.repeat(200))).toBe('🎉'.repeat(100));
});
