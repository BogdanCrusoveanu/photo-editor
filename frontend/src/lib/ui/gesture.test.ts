import { expect, test } from 'vitest';
import { createGesture } from '#lib/ui/gesture.ts';

function setup() {
  let value = 1;
  const log: string[] = [];
  const gesture = createGesture(
    () => value,
    (next) => (value = next),
    () => ({
      onpreview: (next) => log.push(`preview ${next}`),
      oncommit: (next) => log.push(`commit ${next}`),
      oncancel: () => log.push('cancel')
    })
  );
  return { gesture, log, value: () => value };
}

test('many previews end in one commit', () => {
  const { gesture, log } = setup();
  gesture.preview(2);
  gesture.preview(3);
  gesture.commit();
  gesture.commit();
  expect(log).toEqual(['preview 2', 'preview 3', 'commit 3']);
});

test('cancel restores the value from before the gesture', () => {
  const { gesture, log, value } = setup();
  gesture.preview(2);
  gesture.preview(3);
  gesture.cancel();
  expect(value()).toBe(1);
  expect(log).toEqual(['preview 2', 'preview 3', 'preview 1', 'cancel']);
});

test('nothing is reported without a change', () => {
  const { gesture, log } = setup();
  gesture.preview(1);
  gesture.commit();
  gesture.cancel();
  expect(log).toEqual([]);
});

test('a value that stands for several can be chosen', () => {
  const { gesture, log } = setup();
  gesture.preview(1, true);
  gesture.commit();
  expect(log).toEqual(['preview 1', 'commit 1']);
});
