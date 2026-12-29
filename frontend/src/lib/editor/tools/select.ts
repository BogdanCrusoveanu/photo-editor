// The select tool: click, rectangle and drag on the canvas, and the handles for size and rotation.
// The document changes once, when a drag ends. Until then only the nodes move, so Escape can put
// everything back.

import { swapCells } from '#lib/doc/collage.ts';
import {
  carryFrame,
  normalizeAngle,
  rotatedBounds,
  rotatePoint,
  uniteBoxes,
  type Box,
  type Point,
  type RotatedBox
} from '#lib/doc/geometry.ts';
import { enteredGroup, withGroups } from '#lib/doc/groups.ts';
import {
  canEdit,
  canTransform,
  duplicateItems,
  moveItems,
  round,
  updateItems
} from '#lib/doc/ops.ts';
import { itemsAt, itemsTouching } from '#lib/doc/pick.ts';
import {
  SNAP_DISTANCE,
  snapMove,
  snapResize,
  snapTargets,
  type Guide,
  type HandleFrame,
  type SnapTargets
} from '#lib/doc/snap.ts';
import { clampSize, MAX_SIZE, MIN_SIZE } from '#lib/doc/textItems.ts';
import type { DesignDoc, Item } from '#lib/doc/types.ts';
import { settings } from '../panels/settings.svelte.ts';
import { createGuides } from '../render/guides.ts';
import type { ImageCache } from '../render/imageCache.ts';
import {
  createItemNode,
  itemAttrs,
  itemOf,
  type Group,
  type ItemNodes,
  type Layer,
  type Shape,
  type Stage
} from '../render/items.ts';
import { createMarks, SHAKE_MS, shakeShift, type Marks } from '../render/marks.ts';
import {
  createTransformer,
  limitFrame,
  MIN_SIDE,
  frameLimits,
  scalesEvenlyOnly,
  setAnchors
} from '../render/transformer.ts';
import type { EditorStore } from '../store.svelte.ts';
import { snapTurn, type Keys, type Pinch } from './gestures.ts';
import { fitTextItem } from './text.ts';

/** How far the pointer goes, in CSS pixels, before a press becomes a drag. */
const DRAG_DISTANCE = 3;
const GHOST_OPACITY = 0.6;

type Press = Keys & {
  kind: 'press';
  from: Point;
  /** The items under the pointer, the front one first. */
  hits: Item[];
  /** The selection before the press. */
  before: readonly string[];
};

type Gesture =
  | Press
  | {
      kind: 'move';
      from: Point;
      nodes: Shape[];
      /** What stays in place while a copy is dragged. */
      ghosts: Shape[];
      copy: boolean;
      by: Point;
      /** The box around what moves, as it was before. */
      box: Box;
      targets: SnapTargets;
    }
  | { kind: 'marquee'; from: Point; base: readonly string[] }
  | {
      /** A photo on its way from one collage cell to another. */
      kind: 'swap';
      from: Point;
      source: Item;
      /** A faded copy of the cell, which follows the pointer. */
      ghost: Shape;
      /** The cell under the pointer. */
      target: string | null;
    }
  | {
      kind: 'pinch';
      nodes: Shape[];
      /** The items of the nodes and the box around them, as they were before. */
      items: Item[];
      box: RotatedBox;
      /** The hidden members, as they will be. */
      hidden: Item[];
      turned: boolean;
    }
  | {
      kind: 'transform';
      nodes: Shape[];
      rotate: boolean;
      anchor: string;
      min: ReturnType<typeof frameLimits>;
      centred: boolean;
      changed: boolean;
      targets: SnapTargets;
      /** Whether Mod is held, which turns snapping off. */
      free: boolean;
    };

/** What a menu on the canvas is for: the selection, or the canvas itself where nothing can be selected. */
export type MenuTarget = 'selection' | 'canvas';

export type SelectToolOptions = {
  stage: Stage;
  container: HTMLDivElement;
  /** Holds the item nodes. */
  group: Group;
  overlay: Layer;
  nodes: ItemNodes;
  images: ImageCache;
  store: EditorStore;
};

/** Where a node is now, which during a drag is not where the document has its item. */
function frameOf(node: Shape): RotatedBox {
  const { w, h } = itemOf(node);
  return { x: node.x(), y: node.y(), w, h, rotation: node.rotation() };
}

/** One box for all of them: the item itself for one, the upright box around several. */
function boxAround(frames: readonly RotatedBox[]): RotatedBox {
  if (frames.length === 1) return frames[0]!;
  const { x, y, w, h } = uniteBoxes(frames.map(rotatedBounds))!;
  return { x: x + w / 2, y: y + h / 2, w, h, rotation: 0 };
}

/** Whether the point is in a turned box. */
function isInside(box: RotatedBox, point: Point) {
  const { x, y } = rotatePoint(point, box, -box.rotation);
  return Math.abs(x - box.x) <= box.w / 2 && Math.abs(y - box.y) <= box.h / 2;
}

/** Turns the scale that the handles gave a node into size. */
function resize(node: Shape, anchor: string) {
  let item = itemOf(node);
  let w = item.w * Math.abs(node.scaleX());
  let h = item.h * Math.abs(node.scaleY());
  if (item.kind === 'text') {
    if (anchor.startsWith('middle')) {
      // The width alone: the lines wrap again, under the same top edge.
      const fitted = fitTextItem({ ...item, w, x: node.x(), y: node.y() });
      ({ h } = fitted);
      node.position({ x: fitted.x, y: fitted.y });
    } else {
      // A corner scales the letters with the box.
      const size = clampSize(item.size * Math.abs(node.scaleX()));
      w = (item.w * size) / item.size;
      h = (item.h * size) / item.size;
      item = { ...item, size };
    }
  }
  node.setAttrs({
    item: { ...item, w, h },
    width: w,
    height: h,
    offsetX: w / 2,
    offsetY: h / 2,
    scaleX: 1,
    scaleY: 1,
    skewX: 0,
    skewY: 0
  });
}

export class SelectTool {
  private readonly stage: Stage;
  private readonly container: HTMLDivElement;
  private readonly group: Group;
  private readonly nodes: ItemNodes;
  private readonly images: ImageCache;
  private readonly store: EditorStore;
  private readonly overlay: Layer;
  private readonly transformer = createTransformer();
  private readonly listeners = new AbortController();
  private gesture: Gesture | null = null;
  /** The pointer of the gesture, and the document it started on. */
  private pointerId = -1;
  private startDoc: DesignDoc | null = null;
  /** Where the pointer is now, in CSS pixels of the canvas. */
  private pointer: Point = { x: 0, y: 0 };
  /** The item whose lock shakes, and since when. */
  private shake: { id: string; since: number } | null = null;
  /** The theme's colours, as the canvas can use them. */
  private colors = { accent: '', onAccent: '', guide: '' };
  /** The guide lines of what the drag is snapped to now. */
  private snapped: readonly Guide[] = [];

  constructor(options: SelectToolOptions) {
    ({
      stage: this.stage,
      container: this.container,
      group: this.group,
      overlay: this.overlay,
      nodes: this.nodes,
      images: this.images,
      store: this.store
    } = options);
    this.overlay.add(
      createMarks(() => this.marks()),
      createGuides(() => ({ guides: this.snapped, color: this.colors.guide })),
      this.transformer
    );
    this.listenToHandles();
    this.listenToPointer();
    this.listenToTheme();
  }

  /** Puts the handles where the selection now is. Called when anything that they follow changed. */
  refresh() {
    const { store, gesture } = this;
    // Something else changed the design in the middle of a drag, such as an undo.
    if (gesture && store.doc !== this.startDoc) this.cancel();
    if (this.gesture && 'nodes' in this.gesture) return;

    const nodes = this.handledNodes();
    const items = nodes.map(itemOf);
    setAnchors(this.transformer, items);
    this.transformer.nodes(nodes);
    this.readColors();
    this.transformer.setAttrs({
      borderStroke: this.colors.accent,
      anchorStroke: this.colors.accent
    });
    this.overlay.batchDraw();
  }

  /** Draws the marks again, for a change that the handles do not follow. */
  redraw() {
    this.overlay.batchDraw();
  }

  /** Puts back what a drag has changed so far. */
  cancel() {
    const { gesture } = this;
    if (!gesture) return;
    this.gesture = null;
    if (gesture.kind === 'transform') {
      this.transformer.stopTransform();
      this.restore(gesture.nodes);
    } else if (gesture.kind === 'move') {
      this.restore(gesture.nodes, gesture.ghosts);
    } else if (gesture.kind === 'pinch') {
      this.restore(gesture.nodes);
    } else if (gesture.kind === 'swap') {
      this.restore([], [gesture.ghost]);
    } else if (this.store.doc === this.startDoc) {
      // Otherwise an undo has set the selection, and that one stays.
      this.store.selection = gesture.kind === 'press' ? gesture.before : gesture.base;
    }
    this.finish();
  }

  destroy() {
    if (this.gesture?.kind === 'swap') this.gesture.ghost.destroy();
    this.listeners.abort();
    this.gesture = null;
    this.store.live = null;
    this.transformer.destroy();
  }

  /** A variable holds `light-dark(…)`, so a property has to resolve it. Neither one paints here. */
  private readColors() {
    const { style } = this.container;
    style.color = 'var(--accent)';
    style.outlineColor = 'var(--on-accent)';
    style.caretColor = 'var(--guide)';
    const computed = getComputedStyle(this.container);
    this.colors = {
      accent: computed.color,
      onAccent: computed.outlineColor,
      guide: computed.caretColor
    };
  }

  private selectedNodes() {
    const { nodes, store } = this;
    const selected = new Set(store.selection);
    return store.doc.items
      .filter((item) => selected.has(item.id))
      .map((item) => nodes.get(item.id))
      .filter((node) => node !== undefined);
  }

  /** Whether the canvas is for selecting now, not for the view or for one photo in its frame. */
  private get isOn() {
    return this.store.tool === 'select' && this.store.mode.kind === 'normal';
  }

  /** What the handles are around, and what two fingers change. */
  private handledNodes() {
    return this.isOn ? this.selectedNodes().filter(this.movable) : [];
  }

  private movable = (node: Shape) => canTransform(itemOf(node)) && itemOf(node).visible;

  /**
   * The hidden members of the groups of these nodes. They have no part in the handles or in snapping,
   * but change with their group when a drag ends, or its arrangement would be lost.
   */
  private hiddenWith(nodes: readonly Shape[]): Item[] {
    const groups = new Set(nodes.flatMap((node) => itemOf(node).groupId ?? []));
    const selected = new Set(this.store.selection);
    return this.store.doc.items.filter(
      (item) =>
        !item.visible &&
        item.groupId !== null &&
        groups.has(item.groupId) &&
        selected.has(item.id) &&
        canTransform(item)
    );
  }

  /** What a click on this item selects: it, or all of its group. */
  private unit(item: Item): string[] {
    return withGroups(this.store.doc, [item.id]);
  }

  /** A point of the canvas, as one of the design. */
  private toDesign({ x, y }: Point): Point {
    const zoom = this.stage.scaleX();
    return { x: (x - this.stage.x()) / zoom, y: (y - this.stage.y()) / zoom };
  }

  private toCanvas(event: { clientX: number; clientY: number }): Point {
    const box = this.container.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  }

  private listenToPointer() {
    const { signal } = this.listeners;

    this.container.addEventListener(
      'pointerdown',
      (event) => {
        // Touches come as gestures, from `StageController`.
        if (event.button !== 0 || event.pointerType === 'touch') return;
        const keys = { shift: event.shiftKey, alt: event.altKey };
        this.press(this.toCanvas(event), keys, event.pointerId);
      },
      { signal }
    );
    // The same as a double tap, for which some browsers send this too.
    this.container.addEventListener('dblclick', (event) => this.adjust(this.toCanvas(event)), {
      signal
    });
    window.addEventListener(
      'pointermove',
      (event) => {
        if (event.pointerId !== this.pointerId) return;
        const free = event.ctrlKey || event.metaKey;
        this.drag(this.toCanvas(event), event.shiftKey, free);
      },
      { signal }
    );
    window.addEventListener(
      'pointerup',
      (event) => {
        if (event.pointerId !== this.pointerId) return;
        this.pointerId = -1;
        this.release();
      },
      { signal }
    );
    window.addEventListener(
      'pointercancel',
      (event) => {
        if (event.pointerId !== this.pointerId) return;
        this.pointerId = -1;
        this.cancel();
      },
      { signal }
    );
    window.addEventListener(
      'keydown',
      (event) => {
        if (event.key !== 'Escape' || !this.gesture) return;
        // Escape is for the drag alone: nothing else closes or deselects.
        event.preventDefault();
        event.stopPropagation();
        this.cancel();
      },
      { capture: true, signal }
    );
  }

  /** The canvas keeps the colours that it was given, so a change of theme gives them again. */
  private listenToTheme() {
    const { signal } = this.listeners;
    const redraw = () => this.refresh();
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', redraw, { signal });
    const observer = new MutationObserver(redraw);
    observer.observe(document.documentElement, { attributeFilter: ['data-theme'] });
    signal.addEventListener('abort', () => observer.disconnect());
  }

  /** Whether a mouse or a pen is in the middle of something. */
  get isPointing() {
    return this.gesture !== null && this.pointerId !== -1;
  }

  /** The item whose lock shakes now, because someone tried to drag it. */
  get shaking() {
    return this.shake?.id ?? null;
  }

  /**
   * The button or a finger goes down, at a point of the canvas. The mouse or pen of `pointerId` is
   * then followed here. A finger has none, and whoever knows of it calls `drag` and `release`.
   */
  press(from: Point, { shift, alt }: Keys, pointerId = -1) {
    const { store } = this;
    if (this.gesture || !this.isOn) return;
    // On a handle too, in case the drag is cancelled.
    this.pointerId = pointerId;
    // A press on a handle is for the handles, which hear of it only after this: Konva listens to
    // mouse and touch events, and those follow the pointer event.
    if (this.transformer.isTransforming() || this.overlay.getIntersection(from)) return;
    const hits = itemsAt(store.doc, this.toDesign(from));
    const before = store.selection;
    this.gesture = { kind: 'press', from, shift, alt, hits, before };
    this.startDoc = store.doc;
    this.pointer = from;
    // Selected at once, so that it can be dragged. With Shift or Alt the release decides.
    if (!shift && !alt && !hits.some((item) => before.includes(item.id))) {
      store.selection = hits[0] ? this.unit(hits[0]) : [];
    }
  }

  /** Moves what was pressed, or draws the selection rectangle. */
  drag(to: Point, oneAxis: boolean, free = false) {
    const { gesture } = this;
    if (!gesture) return;
    this.pointer = to;
    if (gesture.kind === 'press') {
      const { from } = gesture;
      if (Math.hypot(to.x - from.x, to.y - from.y) >= DRAG_DISTANCE) this.startDrag(gesture);
    }
    if (this.gesture?.kind === 'move') this.moveNodes(this.gesture, oneAxis, free);
    else if (this.gesture?.kind === 'marquee') this.sweep(this.gesture);
    else if (this.gesture?.kind === 'swap') this.carry(this.gesture);
  }

  /** The button or the finger goes up again: a click, or the end of a drag. */
  release() {
    const { gesture } = this;
    if (!gesture || gesture.kind === 'transform' || gesture.kind === 'pinch') return;
    this.gesture = null;
    if (gesture.kind === 'press') this.click(gesture);
    else if (gesture.kind === 'move') this.drop(gesture);
    else if (gesture.kind === 'swap') this.swap(gesture);
    this.finish();
  }

  /** Adjusts the photo at this point inside its frame, or edits the text there. */
  adjust(at: Point) {
    const { store } = this;
    if (this.gesture || !this.isOn) return;
    const item = itemsAt(store.doc, this.toDesign(at))[0];
    // With Shift or Alt the taps can have left it, or gone to what is behind it.
    if (!item || !store.selection.includes(item.id)) return;
    // The first double-click on a group goes into it.
    if (item.groupId !== null && enteredGroup(store.doc, store.selection) !== item.groupId) {
      store.selection = [item.id];
      return;
    }
    if (item.kind === 'photo' && item.content) store.adjustPhoto(item.id);
    else if (item.kind === 'text' && canEdit(item)) store.editText(item.id);
  }

  /**
   * Selects what a menu at this point is for, and says what that is, or `null` if there is no menu
   * now. A selected item under the point keeps the others selected with it.
   */
  pick(at: Point): MenuTarget | null {
    const { store } = this;
    // A finger that rests on a handle is about to drag it.
    if (!this.isOn || this.transformer.isTransforming()) return null;
    this.cancel();
    const hits = itemsAt(store.doc, this.toDesign(at));
    if (hits.length === 0) return 'canvas';
    if (!hits.some((item) => store.selection.includes(item.id))) {
      store.selection = this.unit(hits[0]!);
    }
    return 'selection';
  }

  /** Two fingers begin to move. If they are on the selection it follows them, and this is true. */
  startPinch({ from }: Pinch): boolean {
    const nodes = this.handledNodes();
    if (this.gesture || nodes.length === 0) return false;
    // With both fingers inside the box, their middle is too.
    const box = boxAround(nodes.map(frameOf));
    if (!isInside(box, this.toDesign(from))) return false;
    const items = nodes.map(itemOf);
    this.gesture = { kind: 'pinch', nodes, items, hidden: [], box, turned: false };
    this.startDoc = this.store.doc;
    this.transformer.nodes([]);
    return true;
  }

  pinch({ from, to, scale, rotation }: Pinch) {
    const { gesture } = this;
    if (gesture?.kind !== 'pinch') return;
    const { nodes, items, box } = gesture;
    const start = this.toDesign(from);
    const end = this.toDesign(to);
    // Also not past what a hidden member can follow.
    const all = [...items, ...this.hiddenWith(nodes)];
    const by = Math.min(
      Math.max(
        scale,
        ...all.map((item) =>
          Math.max(
            MIN_SIDE / Math.min(item.w, item.h),
            item.kind === 'text' ? MIN_SIZE / item.size : 0
          )
        )
      ),
      ...all.map((item) => (item.kind === 'text' ? MAX_SIZE / item.size : Infinity))
    );
    const turn = snapTurn(box.rotation, rotation);
    gesture.turned = turn !== 0;
    const follow = (was: RotatedBox): RotatedBox => {
      const scaled = {
        x: start.x + (was.x - start.x) * by,
        y: start.y + (was.y - start.y) * by
      };
      const { x, y } = rotatePoint(scaled, start, turn);
      return {
        x: x + end.x - start.x,
        y: y + end.y - start.y,
        w: was.w * by,
        h: was.h * by,
        rotation: normalizeAngle(was.rotation + turn)
      };
    };
    const followed = (item: Item): Item => {
      const next = { ...item, ...follow(item) };
      if (next.kind === 'text') next.size = clampSize(next.size * by);
      return next;
    };
    nodes.forEach((node, i) => node.setAttrs(itemAttrs(followed(items[i]!))));
    gesture.hidden = this.hiddenWith(nodes).map(followed);
    this.pointer = to;
    this.store.live = { ...follow(box), kind: 'pinch', pointer: to };
    this.stage.batchDraw();
  }

  endPinch() {
    const { gesture } = this;
    if (gesture?.kind !== 'pinch') return;
    this.gesture = null;
    const label = gesture.turned ? 'Resize and rotate' : 'Resize';
    this.commitFrames(label, gesture.nodes, gesture.hidden);
    this.finish();
  }

  private startDrag(press: Press) {
    const { store } = this;
    const { from, hits, shift, alt } = press;
    if (hits.length === 0) {
      const base = shift ? press.before : [];
      this.gesture = { kind: 'marquee', from, base };
      return;
    }
    // What is dragged joins the selection, if no selected item is under the pointer.
    if (!hits.some((item) => store.selection.includes(item.id))) {
      const ids = this.unit(hits[0]!);
      store.selection = shift ? [...new Set([...store.selection, ...ids])] : ids;
    }
    // Others that are selected with it can still move.
    const grabbed = hits.find((item) => store.selection.includes(item.id));
    const nodes = this.handledNodes();
    // The photo of a cell that is locked in place goes to another cell instead, unless something
    // else that is selected can move.
    const swaps = !shift && !alt && nodes.length === 0 && grabbed === hits[0];
    if (swaps && grabbed && this.startSwap(from, grabbed)) return;
    if (grabbed && !canTransform(grabbed)) this.shakeLock(grabbed.id);
    if (nodes.length === 0) {
      this.gesture = null;
      return;
    }
    // Following many nodes while they move is slow, so the handles step aside.
    this.transformer.nodes([]);
    const ghosts = alt
      ? nodes.map((node) => {
          const ghost = createItemNode(itemOf(node), this.images);
          this.group.add(ghost);
          ghost.zIndex(node.zIndex());
          return ghost;
        })
      : [];
    this.gesture = {
      kind: 'move',
      from,
      nodes,
      ghosts,
      copy: alt,
      by: { x: 0, y: 0 },
      box: uniteBoxes(nodes.map((node) => rotatedBounds(itemOf(node))))!,
      // The originals of a copy stay, so they count too.
      targets: this.targetsBeside(alt ? [] : nodes)
    };
  }

  private startSwap(from: Point, source: Item): boolean {
    if (source.kind !== 'photo' || source.cell === null || !source.content) return false;
    if (source.lock !== 'position') return false;
    const ghost = createItemNode(source, this.images);
    ghost.opacity(source.opacity * GHOST_OPACITY);
    this.group.add(ghost);
    this.gesture = { kind: 'swap', from, source, ghost, target: null };
    return true;
  }

  private carry(gesture: Extract<Gesture, { kind: 'swap' }>) {
    const from = this.toDesign(gesture.from);
    const to = this.toDesign(this.pointer);
    const { source, ghost } = gesture;
    ghost.position({ x: source.x + to.x - from.x, y: source.y + to.y - from.y });
    const under = itemsAt(this.store.doc, to).find(
      (item) => item.kind === 'photo' && item.cell !== null && canEdit(item)
    );
    gesture.target = under && under.id !== source.id ? under.id : null;
    this.report('move', [ghost]);
    this.stage.batchDraw();
  }

  private swap({ source, ghost, target }: Extract<Gesture, { kind: 'swap' }>) {
    const { store } = this;
    this.restore([], [ghost]);
    if (target === null) return;
    store.commit('Swap photos', (doc) => swapCells(doc, source.id, target));
    store.selection = [target];
  }

  /** Says without words that an item is locked. */
  private shakeLock(id: string) {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const shake = { id, since: performance.now() };
    this.shake = shake;
    const step = () => {
      if (this.listeners.signal.aborted || this.shake !== shake) return;
      if (performance.now() - shake.since >= SHAKE_MS) this.shake = null;
      else requestAnimationFrame(step);
      this.overlay.batchDraw();
    };
    step();
  }

  /** What a drag of these nodes can snap to: the design, and the other items that are in view. */
  private targetsBeside(nodes: readonly Shape[]): SnapTargets {
    const dragged = new Set(nodes.map((node) => itemOf(node).id));
    const from = this.toDesign({ x: 0, y: 0 });
    const to = this.toDesign({ x: this.stage.width(), y: this.stage.height() });
    const others = this.store.doc.items
      .filter((item) => item.visible && !dragged.has(item.id))
      .map(rotatedBounds)
      .filter(({ x, y, w, h }) => x <= to.x && x + w >= from.x && y <= to.y && y + h >= from.y);
    return snapTargets(this.store.doc, others);
  }

  /** How near an edge must be to snap, in design pixels. */
  private get reach() {
    return SNAP_DISTANCE / this.stage.scaleX();
  }

  /** What the guides show now. */
  get guides() {
    return this.snapped;
  }

  private moveNodes(gesture: Extract<Gesture, { kind: 'move' }>, oneAxis: boolean, free: boolean) {
    const from = this.toDesign(gesture.from);
    const to = this.toDesign(this.pointer);
    const by = { x: to.x - from.x, y: to.y - from.y };
    const axes = { x: true, y: true };
    if (oneAxis) {
      const still = Math.abs(by.x) > Math.abs(by.y) ? 'y' : 'x';
      by[still] = 0;
      axes[still] = false;
    }
    this.snapped = [];
    if (settings.snap && !free) {
      const { box, targets } = gesture;
      const moved = { ...box, x: box.x + by.x, y: box.y + by.y };
      const { dx, dy, guides } = snapMove(moved, targets, this.reach, axes);
      by.x += dx;
      by.y += dy;
      this.snapped = guides;
    }
    gesture.by = by;
    for (const node of gesture.nodes) {
      const item = itemOf(node);
      node.position({ x: item.x + by.x, y: item.y + by.y });
    }
    this.report('move', gesture.nodes);
    this.stage.batchDraw();
  }

  private sweep({ from, base }: Extract<Gesture, { kind: 'marquee' }>) {
    const a = this.toDesign(from);
    const b = this.toDesign(this.pointer);
    const box: Box = {
      x: Math.min(a.x, b.x),
      y: Math.min(a.y, b.y),
      w: Math.abs(b.x - a.x),
      h: Math.abs(b.y - a.y)
    };
    const touched = itemsTouching(this.store.doc, box).map((item) => item.id);
    const added = withGroups(this.store.doc, touched).filter((id) => !base.includes(id));
    this.store.selection = [...base, ...added];
    this.store.live = {
      kind: 'marquee',
      x: box.x + box.w / 2,
      y: box.y + box.h / 2,
      w: box.w,
      h: box.h,
      rotation: 0,
      pointer: this.pointer
    };
    this.overlay.batchDraw();
  }

  private click({ hits, shift, alt, before }: Press) {
    const { store } = this;
    const top = hits[0];
    if (shift) {
      if (!top) return;
      const ids = this.unit(top);
      store.selection = store.selection.includes(top.id)
        ? store.selection.filter((id) => !ids.includes(id))
        : [...new Set([...store.selection, ...ids])];
    } else if (alt) {
      // One deeper than what is selected here, and from the back to the front again. A group is one.
      const units = hits.filter(
        (item, i) =>
          item.groupId === null || hits.findIndex((hit) => hit.groupId === item.groupId) === i
      );
      const at = units.findIndex((item) =>
        this.unit(item).some((id) => store.selection.includes(id))
      );
      const next = units[(at + 1) % units.length];
      store.selection = next ? this.unit(next) : [];
    } else {
      // A member that the user has gone to stays alone.
      const stays = top && before.includes(top.id) && enteredGroup(store.doc, before) !== null;
      store.selection = !top ? [] : stays ? [top.id] : this.unit(top);
      if (top?.kind === 'photo' && top.content) this.images.retry(top.content.assetId);
    }
  }

  private drop({ nodes, ghosts, copy, by }: Extract<Gesture, { kind: 'move' }>) {
    const { store } = this;
    const ids = [...nodes.map(itemOf), ...this.hiddenWith(nodes)].map((item) => item.id);
    this.restore(nodes, ghosts);
    if (!copy) {
      store.commit('Move', (doc) => moveItems(doc, ids, by.x, by.y));
      return;
    }
    // A copy of a group also has the members that are locked in place.
    const groups = new Set(nodes.flatMap((node) => itemOf(node).groupId ?? []));
    const also = store.doc.items.filter(
      (item) =>
        item.groupId !== null &&
        groups.has(item.groupId) &&
        store.selection.includes(item.id) &&
        !ids.includes(item.id)
    );
    let copies: string[] = [];
    store.commit('Duplicate', (doc) => {
      const originals = [...ids, ...also.map((item) => item.id)];
      const result = duplicateItems(doc, originals, (item) => ({
        x: item.x + by.x,
        y: item.y + by.y
      }));
      copies = result.ids;
      return result.doc;
    });
    store.selection = copies;
  }

  /** Puts the frames that the nodes now have into the document, as one step. */
  private commitFrames(label: string, nodes: readonly Shape[], hidden: readonly Item[] = []) {
    const sized = (item: Item, frame: RotatedBox) => {
      const { x, y, w, h, rotation } = frame;
      const size = item.kind === 'text' ? { size: round(item.size) } : {};
      return [item.id, { x, y, w, h, rotation, ...size }] as const;
    };
    const frames = new Map([
      ...nodes.map((node) => sized(itemOf(node), frameOf(node))),
      ...hidden.map((item) => sized(item, item))
    ]);
    this.restore(nodes);
    this.store.commit(label, (doc) =>
      updateItems(doc, [...frames.keys()], (item) => frames.get(item.id)!)
    );
  }

  /** Back to what the document says. */
  private restore(nodes: readonly Shape[], ghosts: readonly Shape[] = []) {
    for (const ghost of ghosts) ghost.destroy();
    for (const node of nodes) {
      const item = this.store.doc.items.find(({ id }) => id === itemOf(node).id);
      if (item) node.setAttrs(itemAttrs(item));
    }
    this.stage.batchDraw();
  }

  /** After any gesture. */
  private finish() {
    this.pointerId = -1;
    this.store.live = null;
    this.snapped = [];
    // The box of several items would otherwise stay turned, or the wrong size.
    this.transformer.nodes([]);
    this.refresh();
  }

  private report(kind: 'move' | 'resize' | 'rotate', nodes: readonly Shape[]) {
    const box = boxAround(nodes.map(frameOf));
    // Several items turn as one, so the angle is that of their box.
    if (kind === 'rotate') box.rotation = normalizeAngle(this.transformer.rotation());
    this.store.live = { ...box, kind, pointer: this.pointer };
  }

  private listenToHandles() {
    const { transformer } = this;

    transformer.on('transformstart', () => {
      const nodes = transformer.nodes() as Shape[];
      const items = nodes.map(itemOf);
      const anchor = transformer.getActiveAnchor()!;
      const rotate = anchor === 'rotater';
      // With `none` a corner always keeps the ratio. A rotation still snaps with `inverted`.
      const even = scalesEvenlyOnly(items) || (items.length === 1 && items[0]!.kind === 'text');
      transformer.shiftBehavior(!rotate && even ? 'none' : 'inverted');
      this.gesture = {
        kind: 'transform',
        nodes,
        rotate,
        anchor,
        min: frameLimits(
          { width: transformer.width(), height: transformer.height() },
          this.limiting(nodes, anchor),
          anchor
        ),
        centred: false,
        changed: false,
        targets: this.targetsBeside(nodes),
        free: false
      };
      this.startDoc = this.store.doc;
    });

    // Called before each step, with the only look at the keys that the handles give, and at where
    // the finger is that drags them: the stage knows only of the first one on the screen.
    transformer.anchorDragBoundFunc((_, next, event) => {
      if (this.gesture?.kind === 'transform') {
        this.gesture.centred = event.altKey;
        this.gesture.free = event.ctrlKey || event.metaKey;
      }
      this.pointer = next;
      return next;
    });

    transformer.limit = (old, next) => {
      const { gesture } = this;
      if (gesture?.kind !== 'transform' || gesture.rotate) return next;
      const snapped = this.snapFrame(old, next, gesture);
      const limited = limitFrame(old, snapped, {
        ...gesture.min,
        anchor: gesture.anchor,
        centred: gesture.centred
      });
      // The minimum size pushed it off the line that it was snapped to.
      if (limited !== snapped) this.snapped = [];
      return limited;
    };

    // Once for each node. A resize changes the frame and not the photo.
    let queued = false;
    transformer.on('transform', ({ target }) => {
      const { gesture } = this;
      if (gesture?.kind !== 'transform') return;
      gesture.changed = true;
      const node = target as Shape;
      // A rotation changes no size, whatever rounding leaves in the scale.
      if (gesture.rotate) node.setAttrs({ scaleX: 1, scaleY: 1, skewX: 0, skewY: 0 });
      else resize(node, gesture.anchor);
      if (queued) return;
      queued = true;
      queueMicrotask(() => {
        queued = false;
        if (this.gesture !== gesture) return;
        // The handles skip a layout that looks unchanged, even after one of them was moved.
        transformer.forceUpdate();
        this.report(gesture.rotate ? 'rotate' : 'resize', gesture.nodes);
      });
    });

    transformer.on('transformend', () => {
      const { gesture } = this;
      // Cancelled, if there is no gesture any more.
      if (gesture?.kind !== 'transform') return;
      this.gesture = null;
      this.snapped = [];
      const label = gesture.rotate ? 'Rotate' : 'Resize';
      if (gesture.changed) this.commitFrames(label, gesture.nodes, this.carried(gesture));
      else this.restore(gesture.nodes);
      // The handles are still in the middle of ending.
      queueMicrotask(() => {
        if (!this.listeners.signal.aborted && !this.gesture) this.finish();
      });
    });
  }

  /**
   * The node that says how a resize or rotation by this handle changed the group, for its hidden
   * members. A side of a text wraps it anew, which says nothing about that.
   */
  private guide(nodes: readonly Shape[], anchor: string) {
    const wraps = anchor.startsWith('middle');
    return nodes.find((node) => !wraps || itemOf(node).kind !== 'text');
  }

  /** What limits a resize: the items of the handles, and the hidden members that will follow. */
  private limiting(nodes: readonly Shape[], anchor: string): Item[] {
    const items = nodes.map(itemOf);
    const hidden = this.guide(nodes, anchor) ? this.hiddenWith(nodes) : [];
    if (hidden.length === 0) return items;
    // As they lie in the box of the handles, which is turned with a single item.
    const turn = this.transformer.rotation();
    return [...items, ...hidden].map((item) => ({ ...item, rotation: item.rotation - turn }));
  }

  /** The hidden members, changed as the handles changed the others. */
  private carried({ nodes, anchor }: Extract<Gesture, { kind: 'transform' }>): Item[] {
    const node = this.guide(nodes, anchor);
    const before = node && this.store.doc.items.find(({ id }) => id === itemOf(node).id);
    if (!node || !before) return [];
    const after = frameOf(node);
    return this.hiddenWith(nodes).map((item) => {
      const frame = carryFrame(item, before, after);
      // Letters grow only with an even scale. Otherwise the text wraps in its new width.
      const scale = frame.w / item.w;
      if (item.kind !== 'text' || Math.abs(frame.h / item.h - scale) > 1e-3) {
        return { ...item, ...frame };
      }
      const size = clampSize(item.size * scale);
      const by = size / item.size;
      return { ...item, ...frame, size, w: item.w * by, h: item.h * by };
    });
  }

  /** Snaps a step of a resize. The handles count in CSS pixels of the canvas. */
  private snapFrame(
    old: HandleFrame,
    next: HandleFrame,
    { anchor, centred, free, targets }: Extract<Gesture, { kind: 'transform' }>
  ): HandleFrame {
    this.snapped = [];
    if (free || !settings.snap) return next;
    const zoom = this.stage.scaleX();
    const x = this.stage.x();
    const y = this.stage.y();
    const corner = /^(top|bottom)-(left|right)$/.test(anchor);
    const even = corner && Math.abs(next.width / old.width - next.height / old.height) < 1e-6;
    const { frame, guides } = snapResize(
      {
        ...next,
        x: (next.x - x) / zoom,
        y: (next.y - y) / zoom,
        width: next.width / zoom,
        height: next.height / zoom
      },
      { anchor, centred, even },
      targets,
      this.reach
    );
    if (guides.length === 0) return next;
    this.snapped = guides;
    return {
      ...frame,
      x: frame.x * zoom + x,
      y: frame.y * zoom + y,
      width: frame.width * zoom,
      height: frame.height * zoom
    };
  }

  /** Outlines where the handles show none, locks, the selection rectangle and what is hovered. */
  private marks(): Marks | null {
    const { store, gesture, shake } = this;
    if (store.mode.kind !== 'normal') return null;
    // During a swap, the cell that would take the photo.
    const pointed = gesture?.kind === 'swap' ? gesture.target : store.hovered;
    const hovered = pointed === null ? undefined : this.nodes.get(pointed);
    const selected = this.isOn ? this.selectedNodes() : [];
    const nodes = selected.filter((node) => itemOf(node).visible);
    const outlineAll = nodes.length > 1 || gesture?.kind === 'move' || gesture?.kind === 'pinch';
    return {
      items: nodes.map((node) => {
        const { id, lock } = itemOf(node);
        const locked = lock !== 'none';
        const shift = shake?.id === id ? shakeShift(performance.now() - shake.since) : 0;
        return { frame: frameOf(node), outline: outlineAll || locked, locked, shift };
      }),
      hovered: hovered ? frameOf(hovered) : null,
      marquee: store.live?.kind === 'marquee' ? store.live : null,
      color: this.colors.accent,
      ink: this.colors.onAccent
    };
  }
}
