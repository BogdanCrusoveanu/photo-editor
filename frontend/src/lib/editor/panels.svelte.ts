// Which panels of the editor are open. The one on the left is kept in the browser for the next design.

export const TOOL_PANELS = ['photos', 'layers', 'collage', 'shapes', 'text'] as const;
export type ToolPanel = (typeof TOOL_PANELS)[number];
export type Panel = ToolPanel | 'properties';

const KEY = 'editor-panels';

export class Panels {
  /** The panel beside the left strip, on a wide screen. */
  left = $state<ToolPanel | null>(null);
  /** The one sheet of a narrow screen. Not kept: it covers the design. */
  sheet = $state<Panel | null>(null);

  constructor() {
    try {
      const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {};
      this.left = TOOL_PANELS.find((panel) => panel === saved.left) ?? null;
    } catch {
      // Storage can be blocked, or hold something else.
    }
  }

  isOpen(panel: Panel, narrow: boolean): boolean {
    if (narrow) return this.sheet === panel;
    // A wide screen always shows the properties, on the right.
    return panel === 'properties' || this.left === panel;
  }

  toggle(panel: Panel, narrow: boolean) {
    const open = this.isOpen(panel, narrow);
    if (narrow) {
      this.sheet = open ? null : panel;
      return;
    }
    if (panel === 'properties') return;
    this.left = open ? null : panel;
    this.save();
  }

  private save() {
    try {
      localStorage.setItem(KEY, JSON.stringify({ left: this.left }));
    } catch {
      // The panels are then as usual the next time.
    }
  }
}
