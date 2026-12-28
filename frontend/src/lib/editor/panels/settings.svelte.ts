// How the fields of the properties panel work. One setting for the whole editor, not part of a design.

import type { Unit } from '#lib/doc/geometry.ts';

export const UNITS: readonly Unit[] = ['px', 'cm', 'mm', 'inch'];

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
