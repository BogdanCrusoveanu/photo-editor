// Undo and redo, see `editor-engine.md § Undo`. Documents are immutable, so keeping earlier ones is enough.

import type { DesignDoc } from '#lib/doc/types.ts';

export interface Snapshot {
  doc: DesignDoc;
  selection: readonly string[];
}

/** In `past`: the state before the action `label`. In `future`: the state after it. */
export interface Entry extends Snapshot {
  label: string;
}

export interface HistoryOptions {
  /** Entries kept for undo. */
  limit?: number;
  /** Milliseconds, for coalescing. */
  now?: () => number;
}

const COALESCE_MS = 600;

export class History {
  private past: Entry[] = [];
  private future: Entry[] = [];
  private readonly limit: number;
  private readonly now: () => number;
  /** The coalescing key and time of the last push, while another push may still join it. */
  private last: { key: string; time: number } | null = null;

  constructor({ limit = 200, now = () => performance.now() }: HistoryOptions = {}) {
    this.limit = limit;
    this.now = now;
  }

  get undoLabel(): string | undefined {
    return this.past.at(-1)?.label;
  }

  get redoLabel(): string | undefined {
    return this.future.at(-1)?.label;
  }

  /**
   * Records an action. With the same `coalesce` key as the push before, and soon enough after it,
   * the two share one entry: the earlier state is the one to go back to.
   */
  push(before: Entry, coalesce?: string) {
    const time = this.now();
    const joins =
      coalesce !== undefined && this.last?.key === coalesce && time - this.last.time <= COALESCE_MS;
    if (!joins) {
      this.past.push(before);
      if (this.past.length > this.limit) this.past.shift();
    }
    this.future = [];
    this.last = coalesce === undefined ? null : { key: coalesce, time };
  }

  /** The documents that undo and redo can bring back. */
  get docs(): DesignDoc[] {
    return [...this.past, ...this.future].map((entry) => entry.doc);
  }

  /** The state to show instead of `current`, or `undefined` when there is nothing to undo. */
  undo(current: Snapshot): Snapshot | undefined {
    return this.step(this.past, this.future, current);
  }

  redo(current: Snapshot): Snapshot | undefined {
    return this.step(this.future, this.past, current);
  }

  /** Changes the documents that are kept, for what undo and redo must not bring back. */
  rewrite(edit: (doc: DesignDoc) => DesignDoc) {
    const change = (entry: Entry) => ({ ...entry, doc: edit(entry.doc) });
    this.past = this.past.map(change);
    this.future = this.future.map(change);
  }

  clear() {
    this.past = [];
    this.future = [];
    this.last = null;
  }

  private step(from: Entry[], to: Entry[], { doc, selection }: Snapshot): Snapshot | undefined {
    const entry = from.pop();
    if (!entry) return undefined;
    to.push({ doc, selection, label: entry.label });
    this.last = null;
    return entry;
  }
}
