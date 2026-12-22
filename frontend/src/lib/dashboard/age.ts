// "2 hours ago", for when a design was last changed.

const format = new Intl.RelativeTimeFormat('en');

/** The units, largest first, with their length in seconds. */
const UNITS = [
  ['year', 31_536_000],
  ['month', 2_592_000],
  ['week', 604_800],
  ['day', 86_400],
  ['hour', 3_600],
  ['minute', 60]
] as const;

/** Both times in milliseconds. A time in the future, from a clock that is off, is "just now". */
export function ago(then: number, now: number): string {
  const seconds = (now - then) / 1000;
  for (const [unit, length] of UNITS) {
    if (seconds >= length) return format.format(-Math.floor(seconds / length), unit);
  }
  return 'just now';
}
