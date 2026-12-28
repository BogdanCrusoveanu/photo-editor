// How the fields of the properties panel work. One setting for the whole editor, not part of a design.

import type { Unit } from '#lib/doc/geometry.ts';
import type { ResizeMode } from '#lib/doc/resizeDoc.ts';

export const UNITS: readonly Unit[] = ['px', 'cm', 'mm', 'inch'];

/** What one step of an arrow key or of a drag on a label is, in each unit. */
export const STEPS: Record<Unit, number> = { px: 1, cm: 0.01, mm: 0.1, inch: 0.01 };

const KEY = 'editor-unit';

function saved(): Unit {
  try {
    const value = localStorage.getItem(KEY);
    return UNITS.find((unit) => unit === value) ?? 'px';
  } catch {
    // Storage can be blocked.
    return 'px';
  }
}

class Settings {
  #unit = $state<Unit>(saved());
  /** Whether width and height change together. */
  keepRatio = $state(true);
  /** What happens to the items when the design gets another size. */
  resizeMode = $state<ResizeMode>('keep');

  get unit() {
    return this.#unit;
  }

  set unit(unit: Unit) {
    this.#unit = unit;
    try {
      localStorage.setItem(KEY, unit);
    } catch {
      // It is then as usual the next time.
    }
  }
}

export const settings = new Settings();
