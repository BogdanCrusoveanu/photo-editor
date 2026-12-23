// Moves and zooms a photo inside its frame, for as long as `store.adjusting` is set. All of it is the one
// open change of the store, so every step here is a preview.

import { toItemBox, type PlacementChange, type Point } from '#lib/doc/geometry.ts';
import { movePhoto } from '#lib/doc/photos.ts';
import { showsAt } from '#lib/doc/pick.ts';
import type { DesignDoc, PhotoItem } from '#lib/doc/types.ts';
import { createAdjustView } from '../render/adjustView.ts';
import { placedPhoto } from '../render/drawItem.ts';
import type { ImageCache } from '../render/imageCache.ts';
import { itemOf, type ItemNodes, type Layer, type Stage } from '../render/items.ts';
import type { EditorStore } from '../store.svelte.ts';
import type { Pinch } from './gestures.ts';

/** How far the pointer goes, in CSS pixels, before a press becomes a drag. */
const DRAG_DISTANCE = 3;

type Press = {
  /** A point of the canvas, and the same one in the design. */
  at: Point;
  from: Point;
  /** The design at that time. Each step of the drag starts from it. */
  start: DesignDoc;
  /** Whether it is where the photo is, or its frame. */
  grabs: boolean;
  dragged: boolean;
};

export type AdjustPhotoOptions = {
  stage: Stage;
  container: HTMLDivElement;
  overlay: Layer;
  nodes: ItemNodes;
  images: ImageCache;
  store: EditorStore;
};

export class AdjustPhoto {
  private readonly stage: Stage;
  private readonly container: HTMLDivElement;
  private readonly nodes: ItemNodes;
  private readonly images: ImageCache;
  private readonly store: EditorStore;
  private readonly listeners = new AbortController();
  private pressed: Press | null = null;
  /** The mouse or pen that pressed, or -1 for a finger. */
  private pointerId = -1;
  /** The design from before a pinch. */
  private pinched: DesignDoc | null = null;
  /** The item whose node is hidden, because the overlay draws it. */
  private hidden: string | null = null;

  constructor(options: AdjustPhotoOptions) {
    ({
      stage: this.stage,
      container: this.container,
      nodes: this.nodes,
      images: this.images,
      store: this.store
    } = options);
    const view = createAdjustView(() => {
      const { photo } = this;
      return photo && { doc: this.store.doc, photo };
    }, this.images);
    options.overlay.add(view);
    this.listenToPointer();
  }

  /** Whether the canvas is for the photo now. The hand tool still moves the view. */
  get isOn() {
    return this.store.adjusting !== null && this.store.tool === 'select';
  }

  /** Whether a mouse or a pen is in the middle of something. */
  get isPointing() {
    return this.pressed !== null && this.pointerId !== -1;
  }

  /** To be called when the design, the selection or the mode changed. */
  refresh() {
    const { store, nodes } = this;
    // Something else was selected, so the user is done with this one.
    const { adjusting, selection } = store;
    if (adjusting !== null && (selection.length !== 1 || selection[0] !== adjusting)) {
      store.finish();
    }
    const id = store.adjusting;
    if (id === null) this.pressed = this.pinched = null;
    if (id === null && this.hidden === null) return;
    if (this.hidden !== null && this.hidden !== id) {
      const node = nodes.get(this.hidden);
      node?.visible(itemOf(node).visible);
    }
    // Each change of the item shows its node again.
    if (id !== null) nodes.get(id)?.visible(false);
    this.hidden = id;
    this.stage.batchDraw();
  }

  destroy() {
    this.listeners.abort();
  }

  /** The button or a finger goes down, at a point of the canvas. */
  press(at: Point, pointerId = -1) {
    const { photo, store } = this;
    if (!photo || !this.isOn || this.pressed) return;
    const from = this.toDesign(at);
    const grabs = showsAt(store.doc, photo, from) || this.isOnPhoto(photo, from);
    this.pressed = { at, from, start: store.doc, grabs, dragged: false };
    this.pointerId = pointerId;
  }

  drag(to: Point) {
    const { pressed } = this;
    if (!pressed) return;
    const { at, from, start, grabs } = pressed;
    pressed.dragged ||= Math.hypot(to.x - at.x, to.y - at.y) >= DRAG_DISTANCE;
    if (pressed.dragged && grabs) this.move(start, { from, to: this.toDesign(to) });
  }

  /** The end of a drag, or a click, which beside the frame says that the user is done. */
  release() {
    const { pressed, photo, store } = this;
    this.pressed = null;
    if (!pressed || !photo || (pressed.dragged && pressed.grabs)) return;
    if (!showsAt(store.doc, photo, pressed.from)) store.finish();
  }

  /** Puts back what one finger did, because another one has joined it, or the browser took over. */
  cancel() {
    const start = this.pressed?.start;
    this.pressed = this.pinched = null;
    if (start) this.store.preview(() => start);
  }

  /** Two fingers: the photo follows both, but does not turn. */
  pinch({ phase, from, to, scale }: Pinch & { phase: 'start' | 'move' | 'end' }) {
    if (phase === 'start') this.pinched = this.store.doc;
    if (this.pinched) {
      this.move(this.pinched, { scale, from: this.toDesign(from), to: this.toDesign(to) });
    }
    if (phase === 'end') this.pinched = null;
  }

  /** What is at this point of the canvas stays there. In the middle of a drag it does nothing. */
  zoom(at: Point, scale: number) {
    if (!this.pressed) this.move(this.store.doc, { scale, from: this.toDesign(at) });
  }

  private get photo(): PhotoItem | null {
    const { adjusting, doc } = this.store;
    if (adjusting === null) return null;
    const item = doc.items.find(({ id }) => id === adjusting);
    return item?.kind === 'photo' ? item : null;
  }

  private move(start: DesignDoc, change: PlacementChange) {
    const { photo, store } = this;
    const size = photo?.content && this.images.sizeOf(photo.content.assetId);
    if (photo && size) store.preview(() => movePhoto(start, photo.id, size, change));
  }

  /** Whether the photo is at this point of the design, also where its frame hides it. */
  private isOnPhoto(photo: PhotoItem, point: Point) {
    const box = placedPhoto(photo, this.images)?.box;
    if (!box) return false;
    const { x, y } = toItemBox(photo, point);
    return x >= box.x && y >= box.y && x <= box.x + box.w && y <= box.y + box.h;
  }

  /** A point of the canvas, as one of the design. */
  private toDesign({ x, y }: Point): Point {
    const zoom = this.stage.scaleX();
    return { x: (x - this.stage.x()) / zoom, y: (y - this.stage.y()) / zoom };
  }

  /** Mouse and pen. Touches come as gestures, from `StageController`. */
  private listenToPointer() {
    const { container } = this;
    const { signal } = this.listeners;
    const toCanvas = (event: PointerEvent): Point => {
      const box = container.getBoundingClientRect();
      return { x: event.clientX - box.left, y: event.clientY - box.top };
    };
    const listen = (target: EventTarget, type: string, handle: (event: PointerEvent) => void) =>
      target.addEventListener(type, (event) => handle(event as PointerEvent), { signal });

    listen(container, 'pointerdown', (event) => {
      if (event.button !== 0 || event.pointerType === 'touch') return;
      this.press(toCanvas(event), event.pointerId);
    });
    listen(window, 'pointermove', (event) => {
      if (this.isPointing && event.pointerId === this.pointerId) this.drag(toCanvas(event));
    });
    listen(window, 'pointerup', (event) => {
      if (this.isPointing && event.pointerId === this.pointerId) this.release();
    });
    listen(window, 'pointercancel', (event) => {
      if (this.isPointing && event.pointerId === this.pointerId) this.cancel();
    });
  }
}
