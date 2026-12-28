// Where the rows of a `SortableList` go. The ones that move stay together, so a place is given by the
// row that stays right below it: `null` for the end of the list.

/** What is held down while a row is picked. */
export type PickKeys = {
  /** Shift: all rows from the last one that was picked. */
  range: boolean;
  /** Mod: adds the row, or takes it out. */
  toggle: boolean;
};

export const isSame = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((key, i) => key === b[i]);

export const staying = (keys: readonly string[], moving: readonly string[]) => {
  const set = new Set(moving);
  return keys.filter((key) => !set.has(key));
};

/** The place for a pointer at `y`: above the first row that stays and has its middle below that. */
export function placeAt(
  rows: readonly { key: string; middle: number }[],
  moving: readonly string[],
  y: number
): string | null {
  const set = new Set(moving);
  return rows.find(({ key, middle }) => middle > y && !set.has(key))?.key ?? null;
}

/** The place that `lead` is at now. */
export function placeOf(keys: readonly string[], moving: readonly string[], lead: string) {
  return staying(keys.slice(keys.indexOf(lead)), moving)[0] ?? null;
}

/** How many of the rows that stay are above the place, or -1 if its row is gone. */
export function indexOfPlace(
  keys: readonly string[],
  moving: readonly string[],
  before: string | null
) {
  const rest = staying(keys, moving);
  return before === null ? rest.length : rest.indexOf(before);
}

/** The place some steps further down, or up for less than zero. It stops at both ends. */
export function stepPlace(
  keys: readonly string[],
  moving: readonly string[],
  before: string | null,
  steps: number
): string | null {
  const rest = staying(keys, moving);
  const index = indexOfPlace(keys, moving, before) + steps;
  return rest[Math.max(0, index)] ?? null;
}
