// The open design and everything about editing it, see `editor-engine.md § State`.

import { createContext } from 'svelte';
import type { Point, RotatedBox } from '#lib/doc/geometry.ts';
import { dissolveSingles } from '#lib/doc/groups.ts';
import type { ShapeId } from '#lib/doc/presets.ts';
import type { DesignDoc } from '#lib/doc/types.ts';
import { History, type HistoryOptions, type Snapshot } from './history.ts';

export type Tool = 'select' | 'hand' | 'text' | 'shape';
export type Mode =
  | { kind: 'normal' }
  | { kind: 'adjustPhoto'; id: string }
  // `isNew`: this change added the text, so leaving it empty takes all of it back.
  | { kind: 'editText'; id: string; isNew: boolean };
export type Edit = (doc: DesignDoc) => DesignDoc;
/**
 * What is being dragged on the canvas, or the selection rectangle: where it is now, in design pixels
 * with `x` and `y` at the centre, and where the pointer is, in CSS pixels of the canvas. For several
 * items it is the box around them.
 */
export type Live = RotatedBox & {
  /** `pinch` is two fingers, which move, resize and rotate at once. */
  kind: 'move' | 'resize' | 'rotate' | 'pinch' | 'marquee';
  pointer: Point;
};

export class EditorStore {
  /** Raw: documents are immutable, and deep proxies would be slow. Change it only through edits. */
  doc = $state.raw() as DesignDoc;
  selection = $state.raw<readonly string[]>([]);
  tool = $state<Tool>('select');
  /** What the shape tool draws. */
  shapeChoice = $state<ShapeId>('rectangle');
  mode = $state.raw<Mode>({ kind: 'normal' });
  /** Not part of undo. */
  view = $state.raw({ zoom: 1, x: 0, y: 0 });
  /** Set only during a drag on the canvas. */
  live = $state.raw<Live | null>(null);
  /** The item that the layers panel points at, which the canvas outlines. */
  hovered = $state<string | null>(null);
  /**
   * What every edit goes through before it is shown, for what follows from the rest of the design,
   * such as the height of a text. It returns `next` itself when there is nothing to add.
   */
  settle: (next: DesignDoc, previous: DesignDoc) => DesignDoc = (next) => next;

  private readonly history: History;
  /** What the history offers, copied here because `History` itself is not reactive. */
  private steps = $state.raw<{ undo?: string; redo?: string }>({});
  /** The state at `begin`, while a change is open. */
  private pending = $state.raw<(Snapshot & { label: string }) | null>(null);

  constructor(doc: DesignDoc, options?: HistoryOptions) {
    this.doc = doc;
    this.history = new History(options);
  }

  /** Whether a change is open: after `begin`, and before `end` or `cancel`. */
  get isChanging() {
    return this.pending !== null;
  }

  /** The photo that is being adjusted in its frame. */
  get adjusting(): string | null {
    return this.mode.kind === 'adjustPhoto' ? this.mode.id : null;
  }

  /** The text that is being typed in. */
  get editing(): string | null {
    return this.mode.kind === 'editText' ? this.mode.id : null;
  }

  /** What `undo` would end and take back first: a change that is open and has changed something. */
  private get unfinished(): string | undefined {
    return this.pending && this.pending.doc !== this.doc ? this.pending.label : undefined;
  }

  get canUndo() {
    return this.undoLabel !== undefined;
  }

  get canRedo() {
    return this.steps.redo !== undefined;
  }

  get undoLabel() {
    return this.unfinished ?? this.steps.undo;
  }

  get redoLabel() {
    return this.steps.redo;
  }

  /** The design as it is now, and every document that undo, redo or `cancel` can bring back. */
  get reachable(): DesignDoc[] {
    return [this.doc, ...(this.pending ? [this.pending.doc] : []), ...this.history.docs];
  }

  /** One edit as one undo step. An edit that returns the same document adds none. */
  commit(label: string, edit: Edit, opts: { coalesce?: string } = {}) {
    this.finish();
    const { doc, selection } = this;
    const next = edit(doc);
    if (next === doc) return;
    this.history.push({ doc, selection, label }, opts.coalesce);
    this.show(this.settle(next, doc), selection);
    this.publish();
  }

  /**
   * Opens a change that is made of many previews, such as a drag. A change that is still open is
   * ended first, under the label it was begun with.
   */
  begin(label = 'Change') {
    this.finish();
    this.pending = { doc: this.doc, selection: this.selection, label };
  }

  /** Each preview starts from the document at `begin`. Without an open change it does nothing. */
  preview(edit: Edit) {
    if (!this.pending) return;
    const { doc } = this.pending;
    const next = edit(doc);
    this.show(next === doc ? doc : this.settle(next, doc), this.selection);
  }

  end(label: string) {
    const before = this.pending;
    if (!before) return;
    if (this.mode.kind === 'editText' && this.dropEmptyText(this.mode)) return;
    this.pending = null;
    this.mode = { kind: 'normal' };
    if (this.doc === before.doc) return;
    this.history.push({ ...before, label });
    this.publish();
  }

  cancel() {
    const before = this.pending;
    if (!before) return;
    this.pending = null;
    this.mode = { kind: 'normal' };
    this.show(before.doc, before.selection);
  }

  /** Ends a change that is still open, so that nothing else gets mixed into it. */
  finish() {
    if (this.pending) this.end(this.pending.label);
  }

  /**
   * Lets the user adjust a photo in its frame, which is one open change: whatever ends that, also ends
   * the mode, and the other way round.
   */
  adjustPhoto(id: string) {
    this.begin('Adjust photo');
    this.selection = [id];
    this.mode = { kind: 'adjustPhoto', id };
  }

  /** Lets the user type in a text, which like adjusting a photo is one open change. */
  editText(id: string) {
    this.begin('Edit text');
    this.selection = [id];
    this.mode = { kind: 'editText', id, isNew: false };
  }

  /** Adds a text item with `edit`, and types in it, all as one step. */
  addAndEditText(id: string, edit: Edit) {
    this.begin('Add text');
    this.preview(edit);
    this.selection = [id];
    this.mode = { kind: 'editText', id, isNew: true };
  }

  /**
   * An edit that can be a part of adjusting a photo or of typing a text. Otherwise it is an undo step
   * of its own.
   */
  change(label: string, edit: Edit) {
    const { doc } = this;
    if (this.mode.kind === 'normal') this.commit(label, edit);
    else this.preview(() => edit(doc));
  }

  /** Removes a text that was left without any. True if that also ended the change. */
  private dropEmptyText({ id, isNew }: { id: string; isNew: boolean }) {
    const item = this.doc.items.find((item) => item.id === id);
    if (item?.kind !== 'text' || item.text.trim()) return false;
    if (isNew) {
      this.cancel();
      return true;
    }
    // Also one that is locked in place: there would be nothing left of it to see.
    const items = dissolveSingles(this.doc.items.filter((other) => other !== item));
    this.show({ ...this.doc, items }, this.selection);
    return false;
  }

  undo() {
    this.finish();
    this.restore(this.history.undo(this));
  }

  redo() {
    this.finish();
    this.restore(this.history.redo(this));
  }

  /**
   * Changes the design as it is now and everything that undo, redo or `cancel` go to, without an undo
   * step. For something that is gone for good, such as a deleted photo.
   */
  rewrite(edit: Edit) {
    const { doc, pending } = this;
    const next = edit(doc);
    this.history.rewrite(edit);
    // Still the same document if nothing was previewed, so that `end` adds no step.
    if (pending) this.pending = { ...pending, doc: pending.doc === doc ? next : edit(pending.doc) };
    if (next !== doc) this.show(next, this.selection);
    // An empty frame has nothing to adjust.
    const adjusted = next.items.find((item) => item.id === this.adjusting);
    if (adjusted?.kind === 'photo' && !adjusted.content) this.cancel();
  }

  private restore(snapshot: Snapshot | undefined) {
    if (!snapshot) return;
    this.show(snapshot.doc, snapshot.selection);
    this.publish();
  }

  /** Shows a document, and drops whatever points to an item that it does not have. */
  private show(doc: DesignDoc, selection: readonly string[]) {
    const has = (id: string) => doc.items.some((item) => item.id === id);
    const kept = selection.filter(has);
    this.doc = doc;
    this.selection = kept.length === selection.length ? selection : kept;
    if (this.mode.kind !== 'normal' && !has(this.mode.id)) this.mode = { kind: 'normal' };
    if (this.hovered !== null && !has(this.hovered)) this.hovered = null;
  }

  private publish() {
    this.steps = { undo: this.history.undoLabel, redo: this.history.redoLabel };
  }
}

/** One store for each open design, shared with the editor's components. */
export const [getEditor, setEditor] = createContext<EditorStore>();
