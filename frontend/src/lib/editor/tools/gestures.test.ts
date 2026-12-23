import { describe, expect, test } from 'vitest';
import { Recognizer, snapTurn, wheelGesture, wheelScale, type Gesture } from './gestures.ts';

type Recorded = [
  time: number,
  type: 'down' | 'move' | 'up' | 'cancel',
  id: number,
  x: number,
  y: number
];

/** What a list of touches is taken for. The timer runs when it has asked to, as in a browser. */
function recognize(events: Recorded[], until = 0) {
  const recognizer = new Recognizer();
  const found: Gesture[] = [];
  const pass = (time: number) => {
    const { deadline } = recognizer;
    if (deadline !== null && deadline <= time) found.push(...recognizer.wait(deadline));
  };
  for (const [time, type, id, x, y] of events) {
    pass(time);
    found.push(...recognizer.feed({ type, id, at: { x, y }, time }));
  }
  pass(until);
  return found;
}

/** The names alone, with the phase of those that go on. */
const names = (events: Recorded[], until?: number) =>
  recognize(events, until).map((g) => ('phase' in g ? `${g.kind} ${g.phase}` : g.kind));

describe('one finger', () => {
  test('is a tap, where it landed, also when it shakes a little', () => {
    const events: Recorded[] = [
      [0, 'down', 1, 100, 100],
      [30, 'move', 1, 103, 104],
      [80, 'up', 1, 104, 104]
    ];
    expect(recognize(events)).toEqual([{ kind: 'tap', at: { x: 100, y: 100 } }]);
  });

  test('drags from where it landed', () => {
    const from = { x: 100, y: 100 };
    const events: Recorded[] = [
      [0, 'down', 1, 100, 100],
      [16, 'move', 1, 105, 100],
      [32, 'move', 1, 110, 100],
      [900, 'move', 1, 150, 120],
      [910, 'up', 1, 150, 120]
    ];
    expect(recognize(events)).toEqual([
      { kind: 'pan', phase: 'start', from, to: { x: 110, y: 100 } },
      { kind: 'pan', phase: 'move', from, to: { x: 150, y: 120 } },
      { kind: 'pan', phase: 'end', from, to: { x: 150, y: 120 } }
    ]);
  });

  test('is a long press after 500 ms, and nothing else afterwards', () => {
    const down: Recorded = [0, 'down', 1, 100, 100];
    expect(names([down], 499)).toEqual([]);
    expect(names([down], 500)).toEqual(['longPress']);
    expect(
      names([
        down,
        [600, 'move', 1, 200, 200],
        [700, 'up', 1, 200, 200],
        [750, 'down', 1, 200, 200]
      ])
    ).toEqual(['longPress']);
  });

  test('a late timer changes nothing', () => {
    const recognizer = new Recognizer();
    const at = { x: 1, y: 1 };
    recognizer.feed({ type: 'down', id: 1, at, time: 0 });
    expect(recognizer.feed({ type: 'up', id: 1, at, time: 520 })).toEqual([
      { kind: 'longPress', at }
    ]);
  });
});

describe('two taps', () => {
  const taps = (time: number, x: number): Recorded[] => [
    [0, 'down', 1, 100, 100],
    [60, 'up', 1, 100, 100],
    [time, 'down', 2, x, 100],
    [time + 60, 'up', 2, x, 100]
  ];

  test('are a double tap if they are close in time and place', () => {
    expect(names(taps(200, 110))).toEqual(['tap', 'doubleTap']);
    expect(names(taps(600, 110))).toEqual(['tap', 'tap']);
    expect(names(taps(200, 160))).toEqual(['tap', 'tap']);
  });

  test('a third one starts again', () => {
    const third: Recorded[] = [
      [400, 'down', 3, 110, 100],
      [450, 'up', 3, 110, 100]
    ];
    expect(names([...taps(200, 110), ...third])).toEqual(['tap', 'doubleTap', 'tap']);
  });

  test('something in between keeps them apart', () => {
    const [down, up, ...second] = taps(300, 100);
    const drag: Recorded[] = [
      [100, 'down', 5, 100, 100],
      [120, 'move', 5, 130, 100],
      [140, 'up', 5, 130, 100]
    ];
    expect(names([down!, up!, ...drag, ...second]).at(-1)).toBe('tap');
  });
});

describe('several fingers', () => {
  test('that touch and leave are a tap of all of them', () => {
    const two: Recorded[] = [
      [0, 'down', 1, 100, 100],
      [20, 'down', 2, 200, 100],
      [90, 'up', 1, 102, 100],
      [110, 'up', 2, 200, 103]
    ];
    expect(recognize(two)).toEqual([{ kind: 'cancel' }, { kind: 'multiTap', fingers: 2 }]);

    const three: Recorded[] = [
      [0, 'down', 1, 100, 100],
      [20, 'down', 2, 200, 100],
      [30, 'down', 3, 300, 100],
      [90, 'up', 2, 200, 100],
      [100, 'up', 1, 100, 100],
      [110, 'up', 3, 300, 100]
    ];
    expect(recognize(three)).toEqual([{ kind: 'cancel' }, { kind: 'multiTap', fingers: 3 }]);
  });

  test('that rest are not', () => {
    const events: Recorded[] = [
      [0, 'down', 1, 100, 100],
      [20, 'down', 2, 200, 100],
      [700, 'up', 1, 100, 100],
      [710, 'up', 2, 200, 100]
    ];
    expect(names(events)).toEqual(['cancel']);
  });

  test('that move apart and turn are a pinch', () => {
    const events: Recorded[] = [
      [0, 'down', 1, 100, 100],
      [10, 'down', 2, 200, 100],
      [20, 'move', 2, 204, 100],
      [30, 'move', 2, 300, 100],
      [40, 'move', 1, 300, -100],
      [50, 'up', 1, 300, -100],
      // What is left on the screen does nothing.
      [60, 'move', 2, 500, 500],
      [70, 'up', 2, 500, 500]
    ];
    const from = { x: 150, y: 100 };
    const [cancel, start, move, end, ...rest] = recognize(events);
    expect(cancel).toEqual({ kind: 'cancel' });
    const moved = { from, to: { x: 200, y: 100 }, scale: 2, rotation: 0 };
    expect(start).toEqual({ kind: 'pinch', phase: 'start', ...moved });
    const turned = { from, to: { x: 300, y: 0 }, scale: 2, rotation: 90 };
    expect(move).toEqual({ kind: 'pinch', phase: 'move', ...turned });
    expect(end).toEqual({ kind: 'pinch', phase: 'end', ...turned });
    expect(rest).toEqual([]);
  });

  test('a second one ends a drag, and the pinch starts from where the first one is', () => {
    const events: Recorded[] = [
      [0, 'down', 1, 100, 100],
      [20, 'move', 1, 200, 100],
      [40, 'down', 2, 300, 100],
      [60, 'move', 2, 400, 100]
    ];
    const found = recognize(events);
    expect(found.slice(1)).toEqual([
      { kind: 'cancel' },
      {
        kind: 'pinch',
        phase: 'start',
        from: { x: 250, y: 100 },
        to: { x: 300, y: 100 },
        scale: 2,
        rotation: 0
      }
    ]);
    // A finger that only brushed the screen during a drag must not undo anything.
    const brushed: Recorded[] = [
      [60, 'up', 2, 300, 100],
      [70, 'up', 1, 200, 100]
    ];
    expect(names([...events.slice(0, 3), ...brushed])).toEqual(['pan start', 'cancel']);
  });

  test('a finger that comes back pinches again, and a third one changes nothing', () => {
    const events: Recorded[] = [
      [0, 'down', 1, 100, 100],
      [10, 'down', 2, 200, 100],
      [20, 'move', 2, 300, 100],
      [30, 'down', 3, 500, 500],
      [40, 'move', 3, 600, 600],
      [50, 'up', 3, 600, 600],
      [60, 'up', 2, 300, 100],
      [70, 'down', 4, 200, 100],
      [80, 'move', 4, 250, 100]
    ];
    expect(names(events)).toEqual(['cancel', 'pinch start', 'pinch end', 'cancel', 'pinch start']);
  });
});

test('a third finger that moves alone starts no pinch, and no jump later', () => {
  const events: Recorded[] = [
    [0, 'down', 1, 100, 100],
    [10, 'down', 2, 200, 100],
    [20, 'down', 3, 300, 100],
    [30, 'move', 3, 400, 100],
    [40, 'up', 1, 100, 100],
    [50, 'move', 3, 401, 100]
  ];
  expect(names(events)).toEqual(['cancel']);
  // The two that are left pinch from where they are now, 200 apart.
  const pinch = recognize([...events, [60, 'move', 3, 600, 100]]).at(-1);
  expect(pinch).toMatchObject({ kind: 'pinch', phase: 'start', scale: 2 });
  // Nor is it a tap any more.
  const left: Recorded[] = [
    [60, 'up', 2, 200, 100],
    [70, 'up', 3, 401, 100]
  ];
  expect(names([...events, ...left])).toEqual(['cancel']);
});

test('the browser can take a touch away', () => {
  const events: Recorded[] = [
    [0, 'down', 1, 100, 100],
    [20, 'move', 1, 200, 100],
    [30, 'cancel', 1, 0, 0],
    [40, 'down', 2, 100, 100],
    [60, 'up', 2, 100, 100]
  ];
  expect(names(events)).toEqual(['pan start', 'cancel', 'tap']);
});

test('fingers that left without a word are forgotten', () => {
  const recognizer = new Recognizer();
  const at = { x: 1, y: 1 };
  recognizer.feed({ type: 'down', id: 3, at, time: -60, primary: true });
  recognizer.feed({ type: 'up', id: 3, at, time: -30 });
  recognizer.feed({ type: 'down', id: 1, at, time: 0, primary: true });
  expect(recognizer.feed({ type: 'down', id: 7, at, time: 90, primary: true })).toEqual([
    { kind: 'cancel' }
  ]);
  expect(recognizer.feed({ type: 'up', id: 7, at, time: 120 })).toEqual([{ kind: 'tap', at }]);
});

describe('the wheel and the trackpad', () => {
  type Wheel = Parameters<typeof wheelGesture>[0];
  const event = (more: Partial<Wheel>): Wheel => ({
    deltaX: 0,
    deltaY: 0,
    deltaMode: 0,
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    ...more
  });
  const wheel = (more: Partial<Wheel>) => wheelGesture(event(more), 600);

  test('move the view, in pixels, lines or pages', () => {
    expect(wheel({ deltaX: 5, deltaY: 10 })).toEqual({ kind: 'pan', dx: -5, dy: -10 });
    expect(wheel({ deltaX: 1, deltaY: 3, deltaMode: 1 })).toEqual({
      kind: 'pan',
      dx: -16,
      dy: -48
    });
    expect(wheel({ deltaX: 1, deltaY: 1, deltaMode: 2 })).toEqual({
      kind: 'pan',
      dx: -600,
      dy: -600
    });
  });

  test('Shift goes sideways, once', () => {
    expect(wheel({ deltaY: 10, shiftKey: true })).toEqual({ kind: 'pan', dx: -10, dy: 0 });
    expect(wheel({ deltaX: 10, shiftKey: true })).toMatchObject({ dx: -10 });
  });

  test('Ctrl is a pinch, and a notch of a mouse wheel is no jump', () => {
    expect(wheel({ deltaY: -10, ctrlKey: true })).toEqual({ kind: 'pinch', scale: Math.exp(0.1) });
    const notch = { kind: 'pinch', scale: Math.exp(-0.25) };
    expect(wheel({ deltaY: 100, ctrlKey: true })).toEqual(notch);
    expect(wheel({ deltaY: 3, deltaMode: 1, metaKey: true })).toEqual(notch);
  });

  test('can also zoom without Ctrl, slower, with Shift too, and never in a jump', () => {
    const scale = (more: Partial<Wheel>) => wheelScale(event(more), 600);
    expect(scale({ deltaY: -40 })).toBe(Math.exp(0.1));
    expect(scale({ deltaX: 40 })).toBe(1);
    // Some browsers turn the wheel sideways by themselves.
    for (const turned of [{ deltaY: -40 }, { deltaX: -40 }]) {
      expect(scale({ ...turned, shiftKey: true })).toBe(Math.exp(0.1));
    }
    expect(scale({ deltaY: -10, ctrlKey: true })).toBe(Math.exp(0.1));
    expect(scale({ deltaY: -1, deltaMode: 2 })).toBe(Math.exp(0.25));
    expect(scale({ deltaY: 5000 })).toBe(Math.exp(-0.25));
  });
});

test.each([
  // Upright, diagonal and on its side pull a little.
  [0, 3, 0],
  [0, 5, 5],
  [0, 43, 45],
  [0, -92, -90],
  [10, 33, 35],
  [170, 12, 10],
  // So does the angle it had, even close to an even one.
  [30, 3, 0],
  [2, 0, 0],
  [2, -1.8, -2]
])('from %f, a turn by %f becomes %f', (start, turn, expected) => {
  expect(snapTurn(start, turn)).toBeCloseTo(expected);
});
