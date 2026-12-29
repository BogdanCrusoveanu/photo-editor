// Owns the Konva stage of one editor, see `editor-engine.md § Canvas`.

import Konva from 'konva/lib/Core.js';
import { Group } from 'konva/lib/Group.js';
import { Layer } from 'konva/lib/Layer.js';
import { Shape } from 'konva/lib/Shape.js';
import { Stage } from 'konva/lib/Stage.js';
import type { PhotoSize, Point } from '#lib/doc/geometry.ts';
import { tracePath } from '#lib/doc/shapes.ts';
import { ownFonts } from '#lib/fonts/own.svelte.ts';
import { loadFontsOf } from '#lib/fonts/registry.ts';
import type { DesignDoc, Fill } from '#lib/doc/types.ts';
import { commands } from '../commands.ts';
import type { EditorStore } from '../store.svelte.ts';
import { AdjustPhoto } from '../tools/adjustPhoto.ts';
import {
  TouchGestures,
  wheelGesture,
  wheelScale,
  type Gesture,
  type Keys
} from '../tools/gestures.ts';
import { SelectTool, type MenuTarget } from '../tools/select.ts';
import { ShapeTool } from '../tools/shape.ts';
import { addText } from '../tools/text.ts';
import { paintFill } from './drawItem.ts';
import { ImageCache, type LocalImages } from './imageCache.ts';
import { syncItems, type ItemNodes } from './items.ts';
import { clampView, fitView, zoomAt, type Size, type View } from './view.ts';

/** The side of one square of the transparent pattern, in CSS pixels. */
const SQUARE = 8;
/** A mid grey that shows against the light and the dark background. */
const EDGE = 'rgb(128 134 144)';

/** What Safari sends for two fingers on a trackpad, and also for two on the screen. */
type SafariGesture = Event & { scale: number; clientX: number; clientY: number };

export type StageOptions = {
  /** What is selected and dragged on the canvas. */
  store: EditorStore;
  /** The controller changed the view: it fitted, or the user zoomed or moved it. */
  onview: (view: View) => void;
  /**
   * A right-click or a long press, at a point of the window: on an item, which is now selected, or
   * where there is none.
   */
  onmenu?: (at: Point, target: MenuTarget) => void;
  /** Where a photo is loaded from. */
  urlOf?: (assetId: string) => string;
  /** Asked first, for photos that need no loading. */
  imageOf?: LocalImages;
};

/** Stages that exist, to check that closing an editor leaves none behind. */
export const stageCount = () => Konva.stages.length;

const opaqueColor = (color: string) => color.length === 7 || color.toLowerCase().endsWith('ff');

function isOpaque(fill: Fill) {
  if (fill.kind === 'none') return false;
  if (fill.kind === 'solid') return opaqueColor(fill.color);
  return opaqueColor(fill.from) && opaqueColor(fill.to);
}

/** Two grey and two white squares. */
function checkerTile() {
  const tile = document.createElement('canvas');
  tile.width = tile.height = SQUARE * 2;
  const paint = tile.getContext('2d')!;
  paint.fillStyle = '#ffffff';
  paint.fillRect(0, 0, SQUARE * 2, SQUARE * 2);
  paint.fillStyle = '#cccccc';
  paint.fillRect(0, 0, SQUARE, SQUARE);
  paint.fillRect(SQUARE, SQUARE, SQUARE, SQUARE);
  return tile;
}

export class StageController {
  private readonly stage: Stage;
  /** Behind the design: the checkerboard. Never exported. */
  private readonly underlay = new Layer({ listening: false });
  /** Clicks are worked out from the document, so the items need no hit graph. */
  private readonly content = new Layer({ listening: false });
  private readonly outline = new Layer({ listening: false });
  /** Selection handles, guides and marquee. Never exported. */
  private readonly overlay = new Layer();
  /** Clipped to the design shape. Its first child is the background. */
  private readonly group: Group;
  private readonly nodes: ItemNodes = new Map();
  private readonly images: ImageCache;
  private readonly select: SelectTool;
  private readonly adjust: AdjustPhoto;
  private readonly shapes: ShapeTool;
  private readonly touch: TouchGestures;
  private readonly store: EditorStore;
  private readonly onview: StageOptions['onview'];
  private readonly onmenu: StageOptions['onmenu'];
  private readonly listeners = new AbortController();
  private stopWatchingRatio = () => {};
  private tile: HTMLCanvasElement | null = null;
  private doc: DesignDoc | null = null;
  private size: Size = { width: 0, height: 0 };
  /** `null` until there is a design and room to fit it into. */
  private view: View | null = null;
  /** The view as it was when fingers began to move it. `null` when they do something else. */
  private held: View | null = null;
  /** Whether the fingers on the canvas are for the photo that is adjusted. */
  private adjusts = false;
  /** Whether one finger draws a shape. */
  private draws = false;
  /** The mouse or pen that moves the view, and where it was last. */
  private mover: { id: number; x: number; y: number } | null = null;

  constructor(
    private readonly container: HTMLDivElement,
    { store, onview, onmenu, urlOf, imageOf }: StageOptions
  ) {
    this.store = store;
    this.onview = onview;
    this.onmenu = onmenu;
    // The overlay too, which can show a photo that is adjusted.
    this.images = new ImageCache(() => this.stage.batchDraw(), urlOf, imageOf);
    this.stage = new Stage({ container, width: 0, height: 0 });

    this.group = new Group({
      clipFunc: (ctx) => {
        if (!this.doc) return;
        tracePath(ctx, this.doc.shape, this.doc.width, this.doc.height);
      }
    });
    this.group.add(
      new Shape({
        listening: false,
        sceneFunc: (ctx) => {
          if (!this.doc) return;
          paintFill(ctx._context, this.doc.background, this.doc.width, this.doc.height);
        }
      })
    );
    this.content.add(this.group);
    this.underlay.add(new Shape({ sceneFunc: (ctx) => this.drawCheckerboard(ctx._context) }));
    this.outline.add(new Shape({ sceneFunc: (ctx) => this.drawEdge(ctx._context) }));
    this.stage.add(this.underlay, this.content, this.outline, this.overlay);

    const tools = {
      stage: this.stage,
      container,
      group: this.group,
      overlay: this.overlay,
      nodes: this.nodes,
      images: this.images,
      store
    };
    this.select = new SelectTool(tools);
    this.adjust = new AdjustPhoto(tools);
    this.shapes = new ShapeTool(tools);
    this.touch = new TouchGestures(
      container,
      (gesture, keys) => this.touched(gesture, keys),
      this.listeners.signal
    );
    this.listenToTrackpad();
    this.listenToMouse();
    this.listenToFonts();
    this.watchPixelRatio();
  }

  /**
   * What to draw: the design of the store, also with photos in it that are still on their way. The
   * tools work on the one of the store.
   */
  setDoc(doc: DesignDoc) {
    const previous = this.doc;
    if (doc === previous) return;
    this.doc = doc;
    syncItems(this.group, this.nodes, previous, doc, this.images, 1);
    // Drawn again afterwards: a font that could not be had is then drawn with another one.
    if (doc.items !== previous?.items) {
      this.images.keepAdjusted(new Set(doc.items.map((item) => item.id)));
      void loadFontsOf(doc.items).then(() => this.stage.batchDraw());
    }
    this.stage.batchDraw();
    if (!this.view) this.fit();
    else {
      // The middle of a design that gets another size stays where it is on screen.
      const { zoom, x, y } = this.view;
      const dx = previous ? ((previous.width - doc.width) * zoom) / 2 : 0;
      const dy = previous ? ((previous.height - doc.height) * zoom) / 2 : 0;
      this.changeView(dx || dy ? { zoom, x: x + dx, y: y + dy } : this.view);
    }
    this.refreshSelection();
  }

  /** The selection, the tool or the mode changed. */
  refreshSelection() {
    // First, because it can end the mode that the other one stands back for.
    this.adjust.refresh();
    this.select.refresh();
  }

  /** The layers panel points at another item. */
  refreshHover() {
    this.select.redraw();
  }

  /** The view as the editor has it. Ignored before the design has been fitted. */
  setView(view: View) {
    if (this.view && view !== this.view) this.changeView(view);
  }

  setSize(width: number, height: number) {
    const before = this.size;
    if (width === before.width && height === before.height) return;
    this.size = { width, height };
    this.stage.size(this.size);
    if (!this.view) {
      this.fit();
      return;
    }
    // What was in the middle stays there.
    const { zoom, x, y } = this.view;
    this.changeView({
      zoom,
      x: x + (width - before.width) / 2,
      y: y + (height - before.height) / 2
    });
  }

  fit() {
    const { doc, size } = this;
    if (!doc || size.width <= 0 || size.height <= 0) return;
    this.changeView(fitView(doc, size));
  }

  /** Without a point, the middle of the canvas stays in place. */
  zoomTo(zoom: number, point = { x: this.size.width / 2, y: this.size.height / 2 }) {
    if (this.view) this.changeView(zoomAt(this.view, point, zoom));
  }

  panBy(dx: number, dy: number) {
    if (!this.view) return;
    const { zoom, x, y } = this.view;
    this.changeView({ zoom, x: x + dx, y: y + dy });
  }

  /** The middle of what is on screen, in design pixels, or `null` before the design was fitted. */
  get middle(): Point | null {
    return this.toDesign({ x: this.size.width / 2, y: this.size.height / 2 });
  }

  /** The size of a photo, or `null` while it is not loaded. */
  photoSize(assetId: string): PhotoSize | null {
    return this.images.sizeOf(assetId);
  }

  /** Where in the design the pointer is, or `null` if it is on something else than the canvas. */
  pointAt(event: MouseEvent): Point | null {
    if (!this.container.contains(event.target as Node | null)) return null;
    return this.toDesign(this.toCanvas(event));
  }

  destroy() {
    this.listeners.abort();
    this.select.destroy();
    this.adjust.destroy();
    this.shapes.destroy();
    this.stopWatchingRatio();
    this.images.destroy();
    this.stage.destroy();
    this.nodes.clear();
  }

  private changeView(wanted: View) {
    if (!this.doc) return;
    // A canvas without a size, such as a hidden one, says nothing about what is visible.
    const view =
      this.size.width > 0 && this.size.height > 0 ? clampView(wanted, this.doc, this.size) : wanted;
    const same =
      this.view && view.zoom === this.view.zoom && view.x === this.view.x && view.y === this.view.y;
    this.view = view;
    if (same) {
      // The editor may hold another object with the same numbers, or a view that was clamped.
      if (view !== wanted) this.onview(view);
      return;
    }
    this.stage.position({ x: view.x, y: view.y });
    this.stage.scale({ x: view.zoom, y: view.zoom });
    this.stage.batchDraw();
    this.onview(view);
  }

  private drawCheckerboard(ctx: CanvasRenderingContext2D) {
    const { doc, view } = this;
    if (!doc || !view || isOpaque(doc.background)) return;
    ctx.save();
    ctx.beginPath();
    tracePath(ctx, doc.shape, doc.width, doc.height);
    ctx.clip();
    // Back to CSS pixels, so that the squares keep their size at every zoom.
    const ratio = this.underlay.getCanvas().getPixelRatio();
    ctx.setTransform(ratio, 0, 0, ratio, view.x * ratio, view.y * ratio);
    ctx.fillStyle = ctx.createPattern((this.tile ??= checkerTile()), 'repeat')!;
    ctx.fillRect(0, 0, doc.width * view.zoom, doc.height * view.zoom);
    ctx.restore();
  }

  private drawEdge(ctx: CanvasRenderingContext2D) {
    const { doc, view } = this;
    if (!doc || !view) return;
    ctx.beginPath();
    tracePath(ctx, doc.shape, doc.width, doc.height);
    ctx.lineWidth = 1 / view.zoom;
    ctx.strokeStyle = EDGE;
    ctx.stroke();
  }

  private toCanvas({ clientX, clientY }: { clientX: number; clientY: number }): Point {
    const box = this.container.getBoundingClientRect();
    return { x: clientX - box.left, y: clientY - box.top };
  }

  private toDesign({ x, y }: Point): Point | null {
    const { view } = this;
    return view && { x: (x - view.x) / view.zoom, y: (y - view.y) / view.zoom };
  }

  /** A menu for what is at this point of the canvas. */
  private openMenu(at: Point) {
    const target = this.select.pick(at);
    if (!target) return;
    const box = this.container.getBoundingClientRect();
    this.onmenu?.({ x: at.x + box.left, y: at.y + box.top }, target);
  }

  /** Fingers on the canvas, see `shortcuts.md § Touch`. */
  private touched(gesture: Gesture, keys: Keys) {
    const { select, adjust, shapes, store } = this;
    // A palm on the screen changes nothing while a pen or a mouse drags something.
    if (select.isPointing || adjust.isPointing || shapes.isPointing || this.mover) {
      this.held = null;
      return;
    }
    // How a gesture starts decides what it is for, until it ends.
    const goesOn = gesture.kind === 'cancel' || ('phase' in gesture && gesture.phase !== 'start');
    if (!goesOn) this.adjusts = adjust.isOn;
    if (this.adjusts && gesture.kind !== 'multiTap') {
      this.touchedPhoto(gesture);
      return;
    }
    if (store.tool === 'text' && gesture.kind === 'tap') {
      this.addTextAt(gesture.at);
      return;
    }
    if (!goesOn) this.draws = store.tool === 'shape';
    if (this.draws && this.touchedShape(gesture, keys)) return;
    switch (gesture.kind) {
      case 'tap':
      case 'doubleTap':
        select.press(gesture.at, keys);
        select.release();
        if (gesture.kind === 'doubleTap') select.adjust(gesture.at);
        break;
      case 'longPress':
        this.openMenu(gesture.at);
        break;
      case 'multiTap': {
        const { fingers } = gesture;
        const command = fingers === 2 ? commands.undo : fingers === 3 ? commands.redo : null;
        if (command?.isEnabled(store)) command.run(store);
        break;
      }
      case 'pan':
        if (gesture.phase === 'start') {
          this.held = store.tool === 'hand' ? this.view : null;
          if (!this.held) select.press(gesture.from, keys);
        }
        if (this.held) this.moveView(this.held, gesture.from, gesture.to);
        else select.drag(gesture.to, keys.shift);
        if (gesture.phase === 'end') {
          select.release();
          this.held = null;
        }
        break;
      case 'pinch':
        if (gesture.phase === 'start') this.held = select.startPinch(gesture) ? null : this.view;
        if (this.held) this.moveView(this.held, gesture.from, gesture.to, gesture.scale);
        else select.pinch(gesture);
        if (gesture.phase === 'end') {
          select.endPinch();
          this.held = null;
        }
        break;
      case 'cancel':
        select.cancel();
        this.held = null;
    }
  }

  private addTextAt(at: Point) {
    const point = this.toDesign(at);
    if (point) addText(this.store, point);
  }

  /** A text is drawn once its font is there, which is heard of here. */
  private listenToFonts() {
    const { signal } = this.listeners;
    const redraw = () => this.stage.batchDraw();
    document.fonts?.addEventListener('loadingdone', redraw, { signal });
    document.fonts?.addEventListener('loadingerror', redraw, { signal });
    // A font of the user's came or went.
    const stop = ownFonts.onchange(() => {
      if (this.doc) void loadFontsOf(this.doc.items).then(redraw);
      redraw();
    });
    signal.addEventListener('abort', stop);
  }

  /** One finger with the shape tool. False for what more fingers do, which is as with any tool. */
  private touchedShape(gesture: Gesture, keys: Keys): boolean {
    const { shapes } = this;
    switch (gesture.kind) {
      case 'tap':
      case 'doubleTap':
        shapes.press(gesture.at);
        shapes.release();
        return true;
      case 'pan':
        if (gesture.phase === 'start') shapes.press(gesture.from);
        shapes.drag(gesture.to, keys.shift);
        if (gesture.phase === 'end') shapes.release();
        return true;
      case 'cancel':
        shapes.cancel();
        return true;
      default:
        return false;
    }
  }

  /** Fingers on the canvas while a photo is adjusted in its frame. */
  private touchedPhoto(gesture: Gesture) {
    const { adjust } = this;
    switch (gesture.kind) {
      case 'tap':
      case 'doubleTap':
        adjust.press(gesture.at);
        adjust.release();
        break;
      case 'pan':
        if (gesture.phase === 'start') adjust.press(gesture.from);
        adjust.drag(gesture.to);
        if (gesture.phase === 'end') adjust.release();
        break;
      case 'pinch':
        adjust.pinch(gesture);
        break;
      case 'cancel':
        adjust.cancel();
    }
  }

  /** What was under `from` in the view `start` comes to be under `to`. */
  private moveView(start: View, from: Point, to: Point, scale = 1) {
    const { zoom, x, y } = zoomAt(start, from, start.zoom * scale);
    this.changeView({ zoom, x: x + to.x - from.x, y: y + to.y - from.y });
  }

  private listenToTrackpad() {
    const { signal } = this.listeners;

    this.container.addEventListener(
      'wheel',
      (event) => {
        event.preventDefault();
        const page = this.size.height;
        if (this.adjust.isOn) {
          this.adjust.zoom(this.toCanvas(event), wheelScale(event, page));
          return;
        }
        const gesture = wheelGesture(event, page);
        if (gesture.kind === 'pan') this.panBy(gesture.dx, gesture.dy);
        else if (this.view) this.zoomTo(this.view.zoom * gesture.scale, this.toCanvas(event));
      },
      { passive: false, signal }
    );

    // Safari sends these instead for a pinch. It also does for fingers on the screen, and would
    // zoom the page then, whatever `touch-action` says.
    let zoom: number | null = null;
    let adjusts = false;
    const pinch = (event: Event) => {
      event.preventDefault();
      if (event.type === 'gesturestart') {
        zoom = this.touch.touching || !this.view ? null : this.view.zoom;
        adjusts = this.adjust.isOn;
      }
      // That of fingers can end after the last of them has left.
      if (zoom === null) return;
      const { scale } = event as SafariGesture;
      const at = this.toCanvas(event as SafariGesture);
      if (adjusts) {
        const phase =
          event.type === 'gesturestart' ? 'start' : event.type === 'gestureend' ? 'end' : 'move';
        this.adjust.pinch({ phase, from: at, to: at, scale, rotation: 0 });
      } else {
        this.zoomTo(zoom * scale, at);
      }
      if (event.type === 'gestureend') zoom = null;
    };
    for (const type of ['gesturestart', 'gesturechange', 'gestureend']) {
      this.container.addEventListener(type, pinch, { signal });
    }
  }

  /** The middle button or the hand tool to move the view, the right button for a menu. */
  private listenToMouse() {
    const { signal } = this.listeners;
    const target = this.container;

    target.addEventListener(
      'contextmenu',
      (event) => {
        // Never the browser's own. Some browsers send this for a long press too.
        event.preventDefault();
        if (this.touch.touching || (event as PointerEvent).pointerType === 'touch') return;
        this.openMenu(this.toCanvas(event));
      },
      { signal }
    );

    // The text tool adds where the button is released: at the press, the browser would take the
    // focus from the text again.
    let pressed = -1;
    target.addEventListener(
      'pointerup',
      (event) => {
        if (event.pointerId !== pressed) return;
        pressed = -1;
        if (this.store.tool === 'text') this.addTextAt(this.toCanvas(event));
      },
      { signal }
    );
    target.addEventListener(
      'pointercancel',
      (event) => {
        if (event.pointerId === pressed) pressed = -1;
      },
      { signal }
    );
    target.addEventListener(
      'pointerdown',
      (event) => {
        if (event.pointerType === 'touch') return;
        pressed = event.button === 0 && this.store.tool === 'text' ? event.pointerId : -1;
        const hand = event.button === 0 && this.store.tool === 'hand';
        if (this.mover || (event.button !== 1 && !hand)) return;
        // The middle button would start the browser's own scrolling.
        if (!hand) event.preventDefault();
        target.setPointerCapture(event.pointerId);
        this.mover = { id: event.pointerId, x: event.clientX, y: event.clientY };
      },
      { signal }
    );
    target.addEventListener(
      'pointermove',
      (event) => {
        const { mover } = this;
        if (event.pointerId !== mover?.id) return;
        this.panBy(event.clientX - mover.x, event.clientY - mover.y);
        this.mover = { id: mover.id, x: event.clientX, y: event.clientY };
      },
      { signal }
    );
    target.addEventListener(
      'lostpointercapture',
      (event) => {
        if (event.pointerId === this.mover?.id) this.mover = null;
      },
      { signal }
    );
  }

  /** The ratio changes when the window moves to another screen, or the browser is zoomed. */
  private watchPixelRatio() {
    const query = matchMedia(`(resolution: ${devicePixelRatio}dppx)`);
    const changed = () => {
      Konva.pixelRatio = devicePixelRatio;
      for (const layer of this.stage.getLayers()) {
        layer.getCanvas().setPixelRatio(devicePixelRatio);
        layer.draw();
      }
      this.watchPixelRatio();
    };
    query.addEventListener('change', changed, { once: true });
    this.stopWatchingRatio = () => query.removeEventListener('change', changed);
  }
}
