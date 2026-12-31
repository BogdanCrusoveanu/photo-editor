<script lang="ts">
  // The picture with zoom and pan, and the box that the crop or shape tool drags over it.

  import { untrack } from 'svelte';
  import ShapeDrawing from '#lib/dashboard/ShapeDrawing.svelte';
  import { clampView, fitView, zoomAt, type View } from '#lib/editor/render/view.ts';
  import { dragBox, type Box, type Handle } from './boxes.ts';
  import type { Pixels, Size } from './compose.ts';
  import { paint, paintPart } from './files.ts';
  import type { ShapeSpec } from '#lib/doc/types.ts';
  import type { Background } from './session.svelte.ts';

  export type Overlay = {
    /** In pixels of the picture that is shown. */
    box: Box;
    bounds: Box;
    ratio: number | null;
    /** Drawn inside the box. */
    shape: ShapeSpec | null;
    label: string;
    onpreview: (box: Box) => void;
    oncommit: () => void;
    oncancel: () => void;
  };

  /** What a brush does on the picture. Points are in pixels of the picture that is shown. */
  export type Painter = {
    /** How wide the brush is, in the same pixels. */
    size: number;
    onstart: (point: { x: number; y: number }, event: PointerEvent) => void;
    onpaint: (points: { x: number; y: number }[]) => void;
    onend: () => void;
    oncancel: () => void;
  };

  /** What a click does on the picture. The point is in pixels of the picture that is shown. */
  export type Picker = (point: { x: number; y: number }, pressed: PointerEvent) => void;

  type Props = {
    picture: Pixels;
    /** The picture as it was, to compare with. `null`: nothing is compared. */
    before?: Pixels | null;
    /** Shows `before` over all of the picture, not only left of the line. */
    whole?: boolean;
    /** The size of the picture, which can be more pixels than `picture` has. */
    full: Size;
    background: Background;
    overlay: Overlay | null;
    /** What is suggested to cut out, as an SVG path in pixels of the picture. The rest is dimmed. */
    outline?: string | null;
    /** One finger or the main button paints, instead of moving the picture. */
    painter?: Painter | null;
    /** A click, or a tap with one finger. Dragging still moves the picture. */
    onpick?: Picker | null;
    /** Whether a click is still being worked out. */
    busy?: boolean;
    /** The zoom that is on, for the top bar. */
    zoom?: number;
  };

  let {
    picture,
    before = null,
    whole = false,
    full,
    background,
    overlay,
    outline = null,
    painter = null,
    onpick = null,
    busy = false,
    zoom = $bindable(1)
  }: Props = $props();

  /** Where the line between before and after is, from 0 at the left to 1. */
  let split = $state(0.5);
  /** How much of the picture shows what it was. */
  const part = $derived(before ? (whole ? 1 : split) : 0);
  let beforeCanvas = $state<HTMLCanvasElement>();

  const HANDLES: (Handle & { name: string })[] = [
    { x: -1, y: -1, name: 'nwse-resize' },
    { x: 0, y: -1, name: 'ns-resize' },
    { x: 1, y: -1, name: 'nesw-resize' },
    { x: -1, y: 0, name: 'ew-resize' },
    { x: 1, y: 0, name: 'ew-resize' },
    { x: -1, y: 1, name: 'nesw-resize' },
    { x: 0, y: 1, name: 'ns-resize' },
    { x: 1, y: 1, name: 'nwse-resize' }
  ];

  let stage: HTMLDivElement;
  let canvas: HTMLCanvasElement;
  let width = $state(0);
  let height = $state(0);
  let view = $state.raw<View>({ zoom: 1, x: 0, y: 0 });

  const viewport = $derived({ width, height });
  const size = $derived(`${full.width}x${full.height}`);
  /** Whether the whole picture is in view, and stays so when the room for it changes. */
  let fitted = true;

  $effect(() => {
    paint(canvas, picture);
  });

  /** Draws a part of the picture again, whose top left corner is at (x, y). */
  export function redraw(part: Pixels, x: number, y: number) {
    paintPart(canvas, part, x, y);
  }

  $effect(() => {
    if (beforeCanvas && before) paint(beforeCanvas, before);
  });

  const clampPart = (value: number) => Math.min(1, Math.max(0, value));
  function divide(event: PointerEvent & { currentTarget: HTMLElement }) {
    // Only while the line holds the pointer: a mouse that merely passes over it does not move it.
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
    split = clampPart((at(event).x - view.x) / (full.width * view.zoom));
  }

  function dividerKey(event: KeyboardEvent) {
    const step = { ArrowLeft: -0.05, ArrowRight: 0.05, Home: -1, End: 1 }[event.key];
    if (step === undefined) return;
    event.preventDefault();
    split = clampPart(split + step);
  }

  // The whole picture again when it gets another size.
  $effect(() => {
    void size;
    untrack(() => {
      fitted = true;
      if (width && height) fit();
    });
  });

  // With more or less room, a zoom that was chosen stays.
  $effect(() => {
    if (!width || !height) return;
    // Not under a brush that is painting.
    untrack(() => {
      if (!painting) settle();
    });
  });

  const settle = () => (fitted ? fit() : move(view));

  $effect(() => {
    zoom = view.zoom;
  });

  const move = (next: View) => (view = clampView(next, full, viewport));
  const middle = () => ({ x: width / 2, y: height / 2 });

  export function fit() {
    fitted = true;
    view = fitView(full, viewport, 24);
  }

  export function zoomTo(next: number, point = middle()) {
    fitted = false;
    move(zoomAt(view, point, next));
  }

  const at = (event: { clientX: number; clientY: number }) => {
    const box = stage.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  };

  /** Fingers or the mouse on the stage, for panning and pinching. */
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- nothing is drawn from it
  const pointers = new Map<number, { x: number; y: number }>();

  /** The pointer that paints. */
  let painting: { id: number; type: string } | null = null;
  /** How far a click may move and still be one, in pixels of the screen. */
  const slack = (event: PointerEvent) => (event.pointerType === 'mouse' ? 4 : 10);
  /** The pointer that may be clicking. */
  let picking: PointerEvent | null = null;
  /** Where the circle of the brush is. */
  let hover = $state.raw<{ x: number; y: number } | null>(null);

  /** Where on the picture. */
  const onPicture = (event: PointerEvent) => {
    const { x, y } = at(event);
    return { x: (x - view.x) / view.zoom, y: (y - view.y) / view.zoom };
  };

  /** Ends the stroke that is going on, if there is one, and keeps it or takes it back. */
  function stopPainting(keep: boolean): boolean {
    if (!painting) return false;
    if (painting.type === 'touch') hover = null;
    painting = null;
    if (keep) painter?.onend();
    else painter?.oncancel();
    settle();
    return true;
  }

  function pointerdown(event: PointerEvent) {
    if (event.button !== 0 && event.button !== 1) return;
    event.preventDefault();
    // As a click would without the line above, so that the next keys are not typed into a field.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    if (painting) {
      // A palm that rests on the screen does nothing while a pen or the mouse paints.
      if (painting.type !== 'touch') return;
      // A second finger makes it a pinch, and a pen takes over from the palm that came before it.
      stopPainting(false);
      if (event.pointerType !== 'touch') pointers.clear();
    }
    stage.setPointerCapture(event.pointerId);
    const paints = painter && event.button === 0 && pointers.size === 0;
    // A second finger makes it a pinch.
    picking = onpick && !painter && event.button === 0 && pointers.size === 0 ? event : null;
    pointers.set(event.pointerId, at(event));
    if (!paints) return;
    painting = { id: event.pointerId, type: event.pointerType };
    hover = at(event);
    painter?.onstart(onPicture(event), event);
  }

  function pointermove(event: PointerEvent) {
    if (painter && (event.pointerType !== 'touch' || painting?.id === event.pointerId)) {
      hover = at(event);
    }
    if (painting?.id === event.pointerId) {
      pointers.set(event.pointerId, at(event));
      // Every place the pointer was at since the last event, not only where it is now.
      const all = event.getCoalescedEvents?.() ?? [];
      painter?.onpaint((all.length ? all : [event]).map(onPicture));
      return;
    }
    const from = pointers.get(event.pointerId);
    if (!from) return;
    if (picking?.pointerId === event.pointerId) {
      const moved = Math.hypot(event.clientX - picking.clientX, event.clientY - picking.clientY);
      if (moved <= slack(event)) return;
      picking = null;
    }
    const to = at(event);
    pointers.set(event.pointerId, to);
    fitted = false;
    const other = [...pointers].find(([id]) => id !== event.pointerId)?.[1];
    if (!other) {
      move({ ...view, x: view.x + to.x - from.x, y: view.y + to.y - from.y });
      return;
    }
    const distance = (p: { x: number; y: number }) => Math.hypot(p.x - other.x, p.y - other.y);
    const centre = { x: (to.x + other.x) / 2, y: (to.y + other.y) / 2 };
    const zoomed = zoomAt(view, centre, view.zoom * (distance(to) / (distance(from) || 1)));
    move({ ...zoomed, x: zoomed.x + (to.x - from.x) / 2, y: zoomed.y + (to.y - from.y) / 2 });
  }

  function release(event: PointerEvent) {
    if (painting?.id === event.pointerId) {
      const kept = event.type !== 'pointercancel';
      // The last bit of a fast stroke can come with the release only.
      if (kept) painter?.onpaint([onPicture(event)]);
      stopPainting(kept);
    }
    pointers.delete(event.pointerId);
    if (picking?.pointerId === event.pointerId) {
      // The keys count that were held when it began.
      const pressed = picking;
      picking = null;
      if (event.type === 'pointerup') onpick?.(onPicture(event), pressed);
    }
  }

  /** Scroll pans, and pinch or Mod+wheel zooms at the pointer. */
  function wheel(event: WheelEvent) {
    event.preventDefault();
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? height : 1;
    const dx = event.deltaX * unit;
    const dy = event.deltaY * unit;
    fitted = false;
    if (event.ctrlKey || event.metaKey) {
      zoomTo(view.zoom * Math.exp(-Math.max(-50, Math.min(50, dy)) / 200), at(event));
    } else if (event.shiftKey && !dx) {
      move({ ...view, x: view.x - dy });
    } else {
      move({ ...view, x: view.x - dx, y: view.y - dy });
    }
  }

  /** A listener of its own, because one of the markup cannot stop the page from scrolling. */
  function wheeled(node: HTMLElement) {
    node.addEventListener('wheel', wheel, { passive: false });
    return () => node.removeEventListener('wheel', wheel);
  }

  let drag: { id: number; handle: Handle; x: number; y: number; box: Box } | null = null;

  function grab(event: PointerEvent, handle: Handle) {
    // One drag at a time: a second finger does not take over.
    if (event.button !== 0 || !overlay || drag) return;
    event.preventDefault();
    // Not a pan.
    event.stopPropagation();
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    drag = { id: event.pointerId, handle, x: event.clientX, y: event.clientY, box: overlay.box };
  }

  function dragged(event: PointerEvent) {
    if (!drag || drag.id !== event.pointerId || !overlay) return;
    const dx = (event.clientX - drag.x) / view.zoom;
    const dy = (event.clientY - drag.y) / view.zoom;
    overlay.onpreview(dragBox(drag.box, drag.handle, dx, dy, overlay.bounds, overlay.ratio));
  }

  function drop(event: PointerEvent) {
    if (drag?.id !== event.pointerId) return;
    drag = null;
    overlay?.oncommit();
  }

  /** Takes back the drag that is going on. Says whether there was one. */
  export function cancelDrag(): boolean {
    if (painting) {
      // The button is still down, and would move the picture from here on.
      pointers.delete(painting.id);
      return stopPainting(false);
    }
    if (picking) {
      pointers.delete(picking.pointerId);
      picking = null;
      return true;
    }
    if (!drag) return false;
    drag = null;
    overlay?.oncancel();
    return true;
  }

  const cursor = $derived.by(() => {
    if (painter && painter.size * view.zoom >= 8) return 'none';
    if (onpick && busy) return 'progress';
    return painter || onpick ? 'crosshair' : null;
  });

  const boxStyle = $derived.by(() => {
    if (!overlay) return '';
    const { x, y, w, h } = overlay.box;
    return `left:${view.x + x * view.zoom}px;top:${view.y + y * view.zoom}px;width:${w * view.zoom}px;height:${h * view.zoom}px`;
  });
</script>

<div
  bind:this={stage}
  bind:clientWidth={width}
  bind:clientHeight={height}
  class="relative size-full touch-none overflow-hidden"
  style:cursor
  role="group"
  aria-label="Preview"
  aria-busy={busy}
  onpointerdown={pointerdown}
  onpointermove={pointermove}
  onpointerup={release}
  onpointercancel={release}
  onpointerleave={() => (hover = null)}
  {@attach wheeled}
>
  <div
    class={['absolute', background.kind === 'checkerboard' && 'ui-checkerboard']}
    role="img"
    aria-label="Your picture, {full.width} × {full.height} pixels"
    style:left="{view.x}px"
    style:top="{view.y}px"
    style:width="{full.width * view.zoom}px"
    style:height="{full.height * view.zoom}px"
    style:background={background.kind === 'white'
      ? '#fff'
      : background.kind === 'black'
        ? '#000'
        : background.kind === 'colour'
          ? background.colour
          : null}
  >
    <!-- Each shows its own side only: through a clear pixel, the other one would be seen. -->
    <canvas
      bind:this={canvas}
      class="block size-full"
      style:clip-path={part ? `inset(0 0 0 ${part * 100}%)` : null}
      style:image-rendering={view.zoom >= 3 ? 'pixelated' : null}
    ></canvas>
    {#if before}
      <canvas
        bind:this={beforeCanvas}
        class="absolute inset-0 size-full"
        style:clip-path="inset(0 {(1 - part) * 100}% 0 0)"
        style:image-rendering={view.zoom >= 3 ? 'pixelated' : null}
      ></canvas>
    {/if}
    {#if outline}
      <svg
        class="outline pointer-events-none absolute inset-0 size-full"
        viewBox="0 0 {full.width} {full.height}"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <path class="rest" d="M0 0H{full.width}V{full.height}H0Z{outline}" />
        <path class="line" d={outline} />
        <path class="line dashes" d={outline} />
      </svg>
    {/if}
  </div>

  {#if before && !whole}
    <div
      class="divider absolute cursor-ew-resize"
      style:left="{view.x + split * full.width * view.zoom}px"
      style:top="{view.y}px"
      style:height="{full.height * view.zoom}px"
      role="slider"
      tabindex="0"
      aria-label="Before and after"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(split * 100)}
      aria-valuetext="{Math.round(split * 100)}% before"
      onkeydown={dividerKey}
      onpointerdown={(event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        // Not a pan.
        event.stopPropagation();
        event.currentTarget.setPointerCapture(event.pointerId);
        event.currentTarget.focus();
      }}
      onpointermove={divide}
    ></div>
  {/if}

  {#if painter && hover}
    <div
      class="brush pointer-events-none absolute rounded-full"
      style:left="{hover.x}px"
      style:top="{hover.y}px"
      style:width="{painter.size * view.zoom}px"
      style:height="{painter.size * view.zoom}px"
    ></div>
  {/if}

  {#if overlay}
    <!-- Dragging is a shortcut; the panel has the same as number fields. -->
    <div
      class="box absolute cursor-move"
      style={boxStyle}
      role="group"
      aria-label={overlay.label}
      onpointerdown={(event) => grab(event, { x: 0, y: 0 })}
      onpointermove={dragged}
      onpointerup={drop}
      onpointercancel={(event) => {
        if (drag?.id === event.pointerId) cancelDrag();
      }}
    >
      {#if overlay.shape}
        <div class="pointer-events-none size-full">
          <ShapeDrawing
            shape={overlay.shape}
            width={overlay.box.w}
            height={overlay.box.h}
            fill="transparent"
          />
        </div>
      {/if}
      {#each HANDLES as handle (`${handle.x},${handle.y}`)}
        <span
          class="handle"
          role="presentation"
          style:left="{(handle.x + 1) * 50}%"
          style:top="{(handle.y + 1) * 50}%"
          style:cursor={handle.name}
          data-handle="{handle.x},{handle.y}"
          onpointerdown={(event) => grab(event, handle)}
        ></span>
      {/each}
    </div>
  {/if}
</div>

<style>
  .outline .rest {
    fill: rgb(0 0 0 / 0.45);
    fill-rule: evenodd;
  }

  /* White dashes on black, to be seen on any picture. */
  .outline .line {
    fill: none;
    stroke: #000;
    stroke-width: 2px;
    vector-effect: non-scaling-stroke;
  }

  .outline .dashes {
    stroke: #fff;
    stroke-dasharray: 6 5;
  }

  /* A thin line that is wide enough to be grabbed. */
  .divider {
    width: 24px;
    transform: translateX(-50%);
  }

  .divider::before {
    content: '';
    position: absolute;
    inset: 0 11px;
    background: #fff;
    box-shadow: 0 0 0 1px var(--accent);
  }

  .divider::after {
    content: '';
    position: absolute;
    top: 50%;
    left: 50%;
    width: 16px;
    height: 32px;
    transform: translate(-50%, -50%);
    border: 2px solid var(--accent);
    border-radius: 8px;
    background: #fff;
  }

  /* White and black, to be seen on any picture. */
  .brush {
    transform: translate(-50%, -50%);
    box-shadow:
      0 0 0 1px #fff,
      0 0 0 2px #000;
  }

  /* What lies outside the box is dimmed. */
  .box {
    outline: 1px solid #fff;
    box-shadow:
      0 0 0 2px var(--accent),
      0 0 0 9999px rgb(0 0 0 / 0.4);
  }

  .handle {
    position: absolute;
    width: 14px;
    height: 14px;
    transform: translate(-50%, -50%);
    border: 2px solid var(--accent);
    border-radius: 3px;
    background: #fff;
  }

  @media (pointer: coarse) {
    .handle {
      width: 24px;
      height: 24px;
    }
  }
</style>
