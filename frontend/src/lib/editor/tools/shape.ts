// Adding shapes: with a click in the panel, or drawn on the canvas with the shape tool.

import type { Point } from '#lib/doc/geometry.ts';
import { addItems } from '#lib/doc/ops.ts';
import { onDesign } from '#lib/doc/photos.ts';
import { shapeChoice, type ShapeChoice } from '#lib/doc/presets.ts';
import { defaultBox, drawnBox, shapeItem } from '#lib/doc/shapeItems.ts';
import type { ShapeItem } from '#lib/doc/types.ts';
import type { Stage } from '../render/items.ts';
import type { EditorStore } from '../store.svelte.ts';

/** A drag that ends nearer to its start than this, in CSS pixels, is a click. */
const DRAG_DISTANCE = 4;

/** Adds the shape at its default size around a point of the design, and selects it. */
export function addShape(store: EditorStore, choice: ShapeChoice, at: Point) {
  let id = '';
  store.commit('Add shape', (doc) => {
    const item = shapeItem(choice, defaultBox(doc, choice, onDesign(doc, at)));
    id = item.id;
    return addItems(doc, [item]);
  });
  store.selection = [id];
  store.tool = 'select';
}

type Drawing = {
  from: Point;
  to: Point;
  /** As it was at the press. */
  choice: ShapeChoice;
  /** What is drawn, from the first move that was far enough. */
  item: ShapeItem | null;
};

export type ShapeToolOptions = {
  stage: Stage;
  container: HTMLDivElement;
  store: EditorStore;
};

export class ShapeTool {
  private readonly stage: Stage;
  private readonly container: HTMLDivElement;
  private readonly store: EditorStore;
  private readonly listeners = new AbortController();
  private drawing: Drawing | null = null;
  /** The mouse or pen that draws. A finger has none. */
  private pointerId = -1;

  constructor({ stage, container, store }: ShapeToolOptions) {
    this.stage = stage;
    this.container = container;
    this.store = store;
    this.listen();
  }

  /** Whether a mouse or a pen is drawing. */
  get isPointing() {
    return this.drawing !== null && this.pointerId !== -1;
  }

  destroy() {
    this.cancel();
    this.listeners.abort();
  }

  /** The button or a finger goes down, at a point of the canvas. */
  press(from: Point, pointerId = -1) {
    if (this.drawing || this.store.tool !== 'shape') return;
    this.pointerId = pointerId;
    this.drawing = { from, to: from, choice: shapeChoice(this.store.shapeChoice), item: null };
  }

  drag(to: Point, keep: boolean) {
    const { drawing, store } = this;
    if (!drawing || this.isOver(drawing)) return;
    drawing.to = to;
    if (!drawing.item && !this.isFar(drawing)) return;
    const { choice } = drawing;
    const box = drawnBox(this.toDesign(drawing.from), this.toDesign(to), choice, keep);
    if (!drawing.item) {
      store.begin('Add shape');
      drawing.item = shapeItem(choice, box);
      store.selection = [];
    }
    const item = { ...drawing.item, ...box };
    store.preview((doc) => addItems(doc, [item]));
    store.live = { ...box, rotation: 0, kind: 'resize', pointer: to };
  }

  /** The button or the finger goes up again. */
  release() {
    const { drawing, store } = this;
    if (!drawing || this.isOver(drawing)) return;
    const { from, choice, item } = drawing;
    if (!this.isFar(drawing)) {
      this.cancel();
      addShape(store, choice, this.toDesign(from));
      return;
    }
    this.end();
    if (!item) return;
    store.end('Add shape');
    store.selection = [item.id];
    store.tool = 'select';
  }

  /** Takes back what has been drawn so far. */
  cancel() {
    if (!this.drawing) return;
    if (this.drawing.item && this.store.isChanging) this.store.cancel();
    this.end();
  }

  /**
   * Gives up a drawing that something else has ended: another tool was chosen before anything showed,
   * or the change was ended, such as by an undo.
   */
  private isOver({ item }: Drawing) {
    const over = this.store.tool !== 'shape' || (item !== null && !this.store.isChanging);
    if (over) this.cancel();
    return over;
  }

  private end() {
    if (this.drawing?.item) this.store.live = null;
    this.drawing = null;
    this.pointerId = -1;
  }

  private isFar({ from, to }: Drawing) {
    return Math.hypot(to.x - from.x, to.y - from.y) >= DRAG_DISTANCE;
  }

  /** A point of the canvas, as one of the design. */
  private toDesign({ x, y }: Point): Point {
    const zoom = this.stage.scaleX();
    return { x: (x - this.stage.x()) / zoom, y: (y - this.stage.y()) / zoom };
  }

  private toCanvas({ clientX, clientY }: PointerEvent): Point {
    const box = this.container.getBoundingClientRect();
    return { x: clientX - box.left, y: clientY - box.top };
  }

  private listen() {
    const { signal } = this.listeners;
    this.container.addEventListener(
      'pointerdown',
      (event) => {
        // Touches come as gestures, from `StageController`.
        if (event.button !== 0 || event.pointerType === 'touch') return;
        this.press(this.toCanvas(event), event.pointerId);
      },
      { signal }
    );
    window.addEventListener(
      'pointermove',
      (event) => {
        if (event.pointerId === this.pointerId) this.drag(this.toCanvas(event), event.shiftKey);
      },
      { signal }
    );
    window.addEventListener(
      'pointerup',
      (event) => {
        if (event.pointerId === this.pointerId) this.release();
      },
      { signal }
    );
    window.addEventListener(
      'pointercancel',
      (event) => {
        if (event.pointerId === this.pointerId) this.cancel();
      },
      { signal }
    );
    window.addEventListener(
      'keydown',
      (event) => {
        const { drawing } = this;
        // A drawing that is over already leaves the key to others.
        if (event.key !== 'Escape' || !drawing || this.isOver(drawing)) return;
        // Escape is for the drawing alone: the tool stays.
        event.preventDefault();
        event.stopPropagation();
        this.cancel();
      },
      { capture: true, signal }
    );
  }
}
