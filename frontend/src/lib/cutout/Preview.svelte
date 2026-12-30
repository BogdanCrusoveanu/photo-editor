<script lang="ts">
  // The picture with zoom and pan, and the box that the crop or shape tool drags over it.

  import { untrack } from 'svelte';
  import ShapeDrawing from '#lib/dashboard/ShapeDrawing.svelte';
  import { clampView, fitView, zoomAt, type View } from '#lib/editor/render/view.ts';
  import { dragBox, type Box, type Handle } from './boxes.ts';
  import type { Pixels, Size } from './compose.ts';
  import { paint } from './files.ts';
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

  type Props = {
    picture: Pixels;
    /** The size of the picture, which can be more pixels than `picture` has. */
    full: Size;
    background: Background;
    overlay: Overlay | null;
    /** The zoom that is on, for the top bar. */
    zoom?: number;
  };

  let { picture, full, background, overlay, zoom = $bindable(1) }: Props = $props();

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
    untrack(() => (fitted ? fit() : move(view)));
  });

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

  function pointerdown(event: PointerEvent) {
    if (event.button !== 0 && event.button !== 1) return;
    event.preventDefault();
    stage.setPointerCapture(event.pointerId);
    pointers.set(event.pointerId, at(event));
  }

  function pointermove(event: PointerEvent) {
    const from = pointers.get(event.pointerId);
    if (!from) return;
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
    pointers.delete(event.pointerId);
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
    if (!drag) return false;
    drag = null;
    overlay?.oncancel();
    return true;
  }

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
  role="group"
  aria-label="Preview"
  onpointerdown={pointerdown}
  onpointermove={pointermove}
  onpointerup={release}
  onpointercancel={release}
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
    <canvas
      bind:this={canvas}
      class="block size-full"
      style:image-rendering={view.zoom >= 3 ? 'pixelated' : null}
    ></canvas>
  </div>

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
