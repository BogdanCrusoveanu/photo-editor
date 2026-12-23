// What fingers, the wheel and a trackpad mean, see `shortcuts.md § Touch`. What is then done with it
// is decided by `StageController`.

import { normalizeAngle, type Point } from '#lib/doc/geometry.ts';

/** How far a finger goes, in CSS pixels, before it is no longer a tap. */
const SLOP = 8;
const LONG_PRESS_MS = 500;
/** Between the end of a tap and the end of the next one. */
const DOUBLE_TAP_MS = 350;
const DOUBLE_TAP_DISTANCE = 32;
/** A rotation this close to an even angle goes there, in degrees. */
const SNAP = 4;
const LINE_HEIGHT = 16;
/** The most one wheel event zooms by, so that a mouse notch is not a jump. */
const WHEEL_ZOOM_MAX = 25;
/** How fast a photo zooms in its frame when the user scrolls, next to a pinch. */
const SCROLL_ZOOM = 1 / 4;

/** Points are in CSS pixels of the canvas, times in milliseconds. */
export type TouchInput =
  | { type: 'down'; id: number; at: Point; time: number; primary?: boolean }
  | { type: 'move' | 'up' | 'cancel'; id: number; at: Point; time: number };

type Phase = 'start' | 'move' | 'end';

/** Two fingers since they landed: the middle between them, how far apart they are and the angle. */
export type Pinch = { from: Point; to: Point; scale: number; rotation: number };

export type Gesture =
  | { kind: 'tap' | 'doubleTap' | 'longPress'; at: Point }
  /** Two or more fingers that touched and left. */
  | { kind: 'multiTap'; fingers: number }
  /** One finger that moves. */
  | { kind: 'pan'; phase: Phase; from: Point; to: Point }
  | ({ kind: 'pinch'; phase: Phase } & Pinch)
  /** What one finger did so far does not count: another one joined, or the browser took over. */
  | { kind: 'cancel' };

type Finger = { id: number; from: Point; at: Point };

const distance = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y);
const middle = (a: Point, b: Point) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const direction = (a: Point, b: Point) => (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;

function measure(a: Finger, b: Finger): Pinch {
  return {
    from: middle(a.from, b.from),
    to: middle(a.at, b.at),
    // Never from nothing, which would make everything endless.
    scale: distance(a.at, b.at) / Math.max(1, distance(a.from, b.from)),
    rotation: normalizeAngle(direction(a.at, b.at) - direction(a.from, b.from))
  };
}

/**
 * Turns touches into gestures. It has no clock and no timer: each input carries its time, and
 * `wait` says that time has passed without one.
 */
export class Recognizer {
  /**
   * `press`: one finger that has not moved. `several`: more than one, and none has moved.
   * `over`: fingers that are still down after the end of their gesture.
   */
  private state: 'idle' | 'press' | 'pan' | 'several' | 'pinch' | 'over' = 'idle';
  /** In the order in which they landed. The first two make a pinch. */
  private fingers: Finger[] = [];
  /** When the first finger landed. */
  private since = 0;
  /** The most fingers at once, or 0 when it can no longer be a tap. */
  private tapping = 0;
  private lastTap: { at: Point; time: number } | null = null;

  /** When to call `wait`, unless something else happens first. */
  get deadline(): number | null {
    return this.state === 'press' ? this.since + LONG_PRESS_MS : null;
  }

  wait(time: number): Gesture[] {
    if (this.deadline === null || time < this.deadline) return [];
    this.state = 'over';
    this.lastTap = null;
    return [{ kind: 'longPress', at: this.fingers[0]!.from }];
  }

  feed(input: TouchInput): Gesture[] {
    // The timer can be late, and what happened since then does not change what came before.
    const gestures = this.wait(input.time);
    if (input.type === 'down') return [...gestures, ...this.down(input)];
    const finger = this.fingers.find(({ id }) => id === input.id);
    if (!finger) return gestures;
    if (input.type === 'cancel') return [...gestures, ...this.cancel(finger)];
    finger.at = input.at;
    return [
      ...gestures,
      ...(input.type === 'move' ? this.move(finger) : this.up(finger, input.time))
    ];
  }

  private down({ id, at, time, primary }: Extract<TouchInput, { type: 'down' }>): Gesture[] {
    // The first finger on the screen, so any earlier ones have left without a word.
    const stale = primary && this.fingers.length > 0;
    if (stale) {
      this.fingers = [];
      this.lastTap = null;
    }
    this.fingers.push({ id, from: at, at });
    if (this.fingers.length === 1) {
      this.state = 'press';
      this.since = time;
      this.tapping = 1;
      return stale ? [{ kind: 'cancel' }] : [];
    }
    if (this.state === 'pinch') return [];
    if (this.state !== 'press' && this.state !== 'several') this.tapping = 0;
    if (this.tapping > 0) this.tapping = Math.max(this.tapping, this.fingers.length);
    const joins = this.state !== 'several';
    this.state = 'several';
    this.lastTap = null;
    if (!joins) return [];
    for (const finger of this.fingers) finger.from = finger.at;
    return [{ kind: 'cancel' }];
  }

  private move(finger: Finger): Gesture[] {
    const { from, at } = finger;
    if (this.state === 'pan') return [{ kind: 'pan', phase: 'move', from, to: at }];
    if (this.state === 'pinch') return this.pinch(finger, 'move');
    if (distance(from, at) < SLOP) return [];
    if (this.state === 'press') {
      this.state = 'pan';
      this.lastTap = null;
      return [{ kind: 'pan', phase: 'start', from, to: at }];
    }
    if (this.state !== 'several') return [];
    this.tapping = 0;
    if (this.fingers.length === 1) this.state = 'over';
    // A third finger alone starts nothing.
    else if (this.fingers.indexOf(finger) < 2) this.state = 'pinch';
    return this.pinch(finger, 'start');
  }

  private up(finger: Finger, time: number): Gesture[] {
    const { from, at } = finger;
    const { state } = this;
    const pinch = this.pinch(finger, 'end');
    this.lift(finger);
    if (state === 'press') return [this.tap(from, time)];
    if (state === 'pan') return [{ kind: 'pan', phase: 'end', from, to: at }];
    if (state !== 'several' || this.fingers.length > 0) return pinch;
    if (this.tapping === 0 || time - this.since >= LONG_PRESS_MS) return [];
    return [{ kind: 'multiTap', fingers: this.tapping }];
  }

  private cancel(finger: Finger): Gesture[] {
    this.lift(finger);
    if (this.fingers.length > 0) this.state = 'over';
    this.lastTap = null;
    return [{ kind: 'cancel' }];
  }

  private tap(at: Point, time: number): Gesture {
    const { lastTap } = this;
    const again =
      lastTap !== null &&
      time - lastTap.time <= DOUBLE_TAP_MS &&
      distance(lastTap.at, at) <= DOUBLE_TAP_DISTANCE;
    // A third tap is a first one again.
    this.lastTap = again ? null : { at, time };
    return { kind: again ? 'doubleTap' : 'tap', at };
  }

  /** Nothing if there is no pinch, or if it is a third finger that did something. */
  private pinch(finger: Finger, phase: Phase): Gesture[] {
    const [a, b] = this.fingers;
    if (this.state !== 'pinch' || !a || !b || (finger !== a && finger !== b)) return [];
    return [{ kind: 'pinch', phase, ...measure(a, b) }];
  }

  /** A pinch is over with either of its fingers. */
  private lift(finger: Finger) {
    const index = this.fingers.indexOf(finger);
    this.fingers.splice(index, 1);
    if (this.fingers.length === 0) this.state = 'idle';
    else if (this.state === 'pinch' && index < 2) this.state = 'over';
    // Another two can be the first ones now, and begin from where they are.
    else if (this.state === 'several') for (const left of this.fingers) left.from = left.at;
  }
}

export type Keys = { shift: boolean; alt: boolean };

/** Feeds the touches on an element to a `Recognizer`. Mouse and pen are left to others. */
export class TouchGestures {
  private readonly recognizer = new Recognizer();
  private readonly down = new Set<number>();
  private keys: Keys = { shift: false, alt: false };
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly target: HTMLElement,
    private readonly ongesture: (gesture: Gesture, keys: Keys) => void,
    signal: AbortSignal
  ) {
    target.addEventListener('pointerdown', (event) => this.feed('down', event), { signal });
    window.addEventListener('pointermove', (event) => this.feed('move', event), { signal });
    window.addEventListener('pointerup', (event) => this.feed('up', event), { signal });
    window.addEventListener('pointercancel', (event) => this.feed('cancel', event), { signal });
    // Konva would take a second finger for a drag of its handles.
    target.addEventListener(
      'touchstart',
      (event) => {
        // Not `touches`, which has fingers beside the element too.
        if (event.targetTouches.length > 1) event.stopPropagation();
      },
      { capture: true, passive: true, signal }
    );
    signal.addEventListener('abort', () => clearTimeout(this.timer));
  }

  /** Whether a finger is on the element. */
  get touching() {
    return this.down.size > 0;
  }

  private feed(type: TouchInput['type'], event: PointerEvent) {
    const { pointerId: id, isPrimary: primary, timeStamp: time } = event;
    if (event.pointerType !== 'touch') return;
    if (type === 'down') {
      if (primary) this.down.clear();
      this.down.add(id);
    } else if (!this.down.has(id)) return;
    else if (type !== 'move') this.down.delete(id);

    this.keys = { shift: event.shiftKey, alt: event.altKey };
    const box = this.target.getBoundingClientRect();
    const at = { x: event.clientX - box.left, y: event.clientY - box.top };
    this.report(this.recognizer.feed({ type, id, at, time, primary }));
  }

  private report(gestures: Gesture[]) {
    clearTimeout(this.timer);
    const { deadline } = this.recognizer;
    if (deadline !== null) {
      const wait = () => this.report(this.recognizer.wait(performance.now()));
      this.timer = setTimeout(wait, Math.max(0, deadline - performance.now()));
    }
    for (const gesture of gestures) this.ongesture(gesture, this.keys);
  }
}

type Wheel = Pick<
  WheelEvent,
  'deltaX' | 'deltaY' | 'deltaMode' | 'ctrlKey' | 'metaKey' | 'shiftKey'
>;

type WheelGesture = { kind: 'pan'; dx: number; dy: number } | { kind: 'pinch'; scale: number };

/** One event of a wheel, as a zoom. */
const zoomBy = (distance: number) =>
  Math.exp(Math.max(-WHEEL_ZOOM_MAX, Math.min(WHEEL_ZOOM_MAX, distance)) / 100);

/** What a wheel zooms by where it does not move the view: there it zooms without Ctrl too. */
export function wheelScale(event: Wheel, page: number): number {
  const gesture = wheelGesture(event, page);
  if (gesture.kind === 'pinch') return gesture.scale;
  // Shift only turns the wheel sideways.
  const distance = event.shiftKey ? gesture.dy || gesture.dx : gesture.dy;
  return zoomBy(distance * SCROLL_ZOOM);
}

/**
 * Two fingers on a trackpad, or a wheel. Browsers send a pinch as a wheel with Ctrl. `page` is what
 * a wheel that counts in pages moves by.
 */
export function wheelGesture(event: Wheel, page: number): WheelGesture {
  const unit = [1, LINE_HEIGHT, page][event.deltaMode] ?? 1;
  const dx = event.deltaX * unit;
  const dy = event.deltaY * unit;
  if (event.ctrlKey || event.metaKey) {
    return { kind: 'pinch', scale: zoomBy(-dy) };
  }
  // Some browsers turn the wheel sideways by themselves.
  if (event.shiftKey && dx === 0) return { kind: 'pan', dx: -dy, dy: 0 };
  return { kind: 'pan', dx: -dx, dy: -dy };
}

/**
 * How far to turn something that stands at `start`, with a light pull to 0°, 45°, 90° and so on, and
 * to where it was, so that a pinch for the size alone does not tilt it.
 */
export function snapTurn(start: number, turn: number): number {
  const even = Math.round((start + turn) / 45) * 45 - start;
  const nearest = Math.abs(turn) <= Math.abs(turn - even) ? 0 : even;
  return Math.abs(turn - nearest) < SNAP ? nearest : turn;
}
