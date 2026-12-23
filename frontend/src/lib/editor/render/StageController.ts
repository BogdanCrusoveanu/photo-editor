// Owns the Konva stage of one editor, see `editor-engine.md § Canvas`.

import Konva from 'konva/lib/Core.js';
import { Group } from 'konva/lib/Group.js';
import { Layer } from 'konva/lib/Layer.js';
import { Shape } from 'konva/lib/Shape.js';
import { Stage } from 'konva/lib/Stage.js';
import { tracePath } from '#lib/doc/shapes.ts';
import type { DesignDoc, Fill } from '#lib/doc/types.ts';
import type { EditorStore } from '../store.svelte.ts';
import { SelectTool } from '../tools/select.ts';
import { paintFill } from './drawItem.ts';
import { ImageCache } from './imageCache.ts';
import { syncItems, type ItemNodes } from './items.ts';
import { clampView, fitView, zoomAt, type Size, type View } from './view.ts';

/** The side of one square of the transparent pattern, in CSS pixels. */
const SQUARE = 8;
/** A mid grey that shows against the light and the dark background. */
const EDGE = 'rgb(128 134 144)';
const LINE_HEIGHT = 16;
/** The most one wheel event zooms by, so that a mouse notch is not a jump. */
const WHEEL_ZOOM_MAX = 25;

export type StageOptions = {
  /** What is selected and dragged on the canvas. */
  store: EditorStore;
  /** The controller changed the view: it fitted, or the user zoomed or moved it. */
  onview: (view: View) => void;
  /** Where a photo is loaded from. */
  urlOf?: (assetId: string) => string;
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
  private readonly store: EditorStore;
  private readonly onview: StageOptions['onview'];
  private readonly listeners = new AbortController();
  private stopWatchingRatio = () => {};
  private tile: HTMLCanvasElement | null = null;
  private doc: DesignDoc | null = null;
  private size: Size = { width: 0, height: 0 };
  /** `null` until there is a design and room to fit it into. */
  private view: View | null = null;

  constructor(
    private readonly container: HTMLDivElement,
    { store, onview, urlOf }: StageOptions
  ) {
    this.store = store;
    this.onview = onview;
    this.images = new ImageCache(() => this.content.batchDraw(), urlOf);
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

    this.select = new SelectTool({
      stage: this.stage,
      container,
      group: this.group,
      overlay: this.overlay,
      nodes: this.nodes,
      images: this.images,
      store
    });
    this.listen();
    this.watchPixelRatio();
  }

  setDoc(doc: DesignDoc) {
    const previous = this.doc;
    if (doc === previous) return;
    this.doc = doc;
    syncItems(this.group, this.nodes, previous, doc, this.images, 1);
    this.stage.batchDraw();
    if (this.view) this.changeView(this.view);
    else this.fit();
    this.select.refresh();
  }

  /** The selection or the tool changed. */
  refreshSelection() {
    this.select.refresh();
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

  destroy() {
    this.listeners.abort();
    this.select.destroy();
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

  /**
   * Wheel to move, Mod+wheel to zoom, middle button or the hand tool to drag. More gestures come in
   * story 046.
   */
  private listen() {
    const { signal } = this.listeners;
    const target = this.container;

    target.addEventListener(
      'wheel',
      (event) => {
        event.preventDefault();
        const unit = [1, LINE_HEIGHT, this.size.height][event.deltaMode] ?? 1;
        let dx = event.deltaX * unit;
        let dy = event.deltaY * unit;
        if (event.ctrlKey || event.metaKey) {
          const step = Math.max(-WHEEL_ZOOM_MAX, Math.min(WHEEL_ZOOM_MAX, dy));
          const box = target.getBoundingClientRect();
          const point = { x: event.clientX - box.left, y: event.clientY - box.top };
          if (this.view) this.zoomTo(this.view.zoom * Math.exp(-step / 100), point);
          return;
        }
        if (event.shiftKey && dx === 0) [dx, dy] = [dy, 0];
        this.panBy(-dx, -dy);
      },
      { passive: false, signal }
    );

    let from: { id: number; x: number; y: number } | null = null;
    target.addEventListener(
      'pointerdown',
      (event) => {
        const hand = event.button === 0 && this.store.tool === 'hand';
        if (from || (event.button !== 1 && !hand)) return;
        // The middle button would start the browser's own scrolling.
        if (!hand) event.preventDefault();
        target.setPointerCapture(event.pointerId);
        from = { id: event.pointerId, x: event.clientX, y: event.clientY };
      },
      { signal }
    );
    target.addEventListener(
      'pointermove',
      (event) => {
        if (event.pointerId !== from?.id) return;
        this.panBy(event.clientX - from.x, event.clientY - from.y);
        from = { id: from.id, x: event.clientX, y: event.clientY };
      },
      { signal }
    );
    target.addEventListener(
      'lostpointercapture',
      (event) => {
        if (event.pointerId === from?.id) from = null;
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
