import { expect, test } from 'vitest';
import { APP_NAME } from '#lib/app.ts';

test('the app has a name', () => {
  expect(APP_NAME).toBe('Photo editor');
});
