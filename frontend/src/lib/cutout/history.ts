// Undo and redo of the PNG creator. A change of the mask keeps only the rectangle that changed, any
// other change keeps the values before and after.

import type { Box } from './boxes.ts';

export type Step<Values> =
  | { kind: 'values'; before: Values; after: Values }
  | { kind: 'mask'; box: Box; before: Uint8Array; after: Uint8Array };

export const MAX_STEPS = 100;
export const MAX_BYTES = 256 * 1024 * 1024;

const bytesOf = <Values>(step: Step<Values>) =>
  step.kind === 'mask' ? step.before.byteLength + step.after.byteLength : 0;

export class History<Values> {
  private past: Step<Values>[] = [];
  private future: Step<Values>[] = [];
  private bytes = 0;
  /** Another number after every change. */
  version = 0;

  constructor(
    private readonly maxSteps = MAX_STEPS,
    private readonly maxBytes = MAX_BYTES
  ) {}

  /** The step that `undo` would take back. */
  get last(): Step<Values> | undefined {
    return this.past.at(-1);
  }

  get canUndo() {
    return this.past.length > 0;
  }

  get canRedo() {
    return this.future.length > 0;
  }

  push(step: Step<Values>) {
    this.version++;
    for (const dropped of this.future) this.bytes -= bytesOf(dropped);
    this.future = [];
    this.past.push(step);
    this.bytes += bytesOf(step);
    while (this.past.length > this.maxSteps || this.bytes > this.maxBytes) {
      this.bytes -= bytesOf(this.past.shift()!);
    }
  }

  /** Forgets the last step, for one that takes its place. */
  dropLast() {
    const step = this.past.pop();
    if (step) this.bytes -= bytesOf(step);
    this.version++;
  }

  /** The step to take back. */
  undo() {
    this.version++;
    const step = this.past.pop();
    if (step) this.future.push(step);
    return step;
  }

  /** The step to take again. */
  redo() {
    this.version++;
    const step = this.future.pop();
    if (step) this.past.push(step);
    return step;
  }
}
