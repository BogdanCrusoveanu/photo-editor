<script lang="ts">
  // The open image: the tools, the preview, and what takes the picture out.

  import Crop from '@lucide/svelte/icons/crop';
  import Minus from '@lucide/svelte/icons/minus';
  import Plus from '@lucide/svelte/icons/plus';
  import Redo from '@lucide/svelte/icons/redo-2';
  import Scaling from '@lucide/svelte/icons/scaling';
  import Shapes from '@lucide/svelte/icons/shapes';
  import Undo from '@lucide/svelte/icons/undo-2';
  import { untrack } from 'svelte';
  import { ExportError } from '#lib/editor/export/errors.ts';
  import { fileName } from '#lib/editor/export/fileName.ts';
  import { copyPng, download } from '#lib/editor/export/save.ts';
  import PasteButton from '#lib/intake/PasteButton.svelte';
  import Button from '#lib/ui/Button.svelte';
  import ColorField from '#lib/ui/ColorField.svelte';
  import IconButton from '#lib/ui/IconButton.svelte';
  import { toasts } from '#lib/ui/toasts.svelte.ts';
  import { cropRatio, type CropRatio } from './boxes.ts';
  import {
    compose,
    regionOf,
    shapeBox,
    type ComposeInput,
    type Pixels,
    type Size
  } from './compose.ts';
  import CropPanel from './CropPanel.svelte';
  import CutoutToolbar from './CutoutToolbar.svelte';
  import { toPng, type Opened } from './files.ts';
  import Preview, { type Overlay } from './Preview.svelte';
  import { MAX_SOURCE_SIDE, type CutoutSession } from './session.svelte.ts';
  import ShapePanel from './ShapePanel.svelte';
  import SizePanel from './SizePanel.svelte';

  type Props = {
    session: CutoutSession;
    opened: Opened;
    /** Another image, pasted or picked. */
    onfiles: (files: File[]) => void;
    onopen: () => void;
  };

  let { session, opened, onfiles, onopen }: Props = $props();

  type Tool = 'crop' | 'shape' | 'size';
  const TOOLS = [
    { id: 'crop', label: 'Crop', icon: Crop },
    { id: 'shape', label: 'Shape', icon: Shapes },
    { id: 'size', label: 'Size', icon: Scaling }
  ] as const;
  const BACKGROUNDS = [
    { kind: 'checkerboard', label: 'Checkerboard' },
    { kind: 'white', label: 'White' },
    { kind: 'black', label: 'Black' },
    { kind: 'colour', label: 'Colour' }
  ] as const;
  const NOTHING = 'There is nothing to save: every pixel is transparent.';

  let tool = $state<Tool | null>(null);
  let cropChoice = $state<CropRatio>('free');
  let preview = $state<ReturnType<typeof Preview>>();
  let zoom = $state(1);
  let working = $state<'download' | 'copy' | null>(null);
  /** Before and after, with a line across the picture. */
  let compare = $state(false);
  /** Whether X is held, which shows the picture as it was. */
  let holding = $state(false);
  const comparing = $derived((compare || holding) && session.isCut);

  const placing = $derived(tool === 'shape' && session.values.placement !== null);
  const full = $derived({ x: 0, y: 0, w: session.source.width, h: session.source.height });

  /**
   * A large result is previewed with fewer pixels, no more than an image is opened with: each change
   * would otherwise make hundreds of megabytes.
   */
  function capped(size: Size): Size {
    const scale = Math.min(1, MAX_SOURCE_SIDE / Math.max(size.width, size.height));
    return {
      width: Math.max(1, Math.round(size.width * scale)),
      height: Math.max(1, Math.round(size.height * scale))
    };
  }

  /** What the preview shows. While a box is dragged, that is the picture under the box. */
  function shownInput(input: ComposeInput): ComposeInput {
    const plain = { shape: null, placement: null, size: null, trim: false };
    if (tool === 'crop') return { ...input, ...plain, crop: full };
    if (placing) return { ...input, ...plain };
    return input;
  }

  /** Changes only when the preview must be made again, so that a dragged box costs nothing. */
  const shownKey = $derived.by(() => {
    const rest = { ...shownInput(session.settings), source: null, mask: null };
    return `${session.maskVersion} ${JSON.stringify([rest, session.values.edges])}`;
  });

  /** The preview, and the size the picture really has. `null`: there is nothing in it. */
  let shown = $state.raw<{ picture: Pixels; full: Size } | null | undefined>(undefined);
  $effect(() => {
    void shownKey;
    // Once per frame, however often a slider moves.
    const frame = requestAnimationFrame(() => {
      const input = untrack(() => shownInput(session.input));
      const picture = compose({ ...input, size: input.size && capped(input.size) });
      shown = picture && { picture, full: input.size ?? picture };
    });
    return () => cancelAnimationFrame(frame);
  });

  /** Changes when the picture as it was does: the edge matters to it only through trimming. */
  const beforeKey = $derived.by(() => {
    const rest = { ...shownInput(session.settings), source: null, mask: null };
    const cut = rest.trim ? [session.maskVersion, session.values.edges] : null;
    return JSON.stringify([rest, cut]);
  });

  /** The same part of the picture as it was, only while it is looked at. */
  let before = $state.raw<Pixels | null>(null);
  $effect(() => {
    void beforeKey;
    if (!comparing) {
      before = null;
      return;
    }
    const frame = requestAnimationFrame(() => {
      const after = untrack(() => shownInput(session.input));
      const input = untrack(() => shownInput(session.original));
      const size = input.size && capped(input.size);
      before = compose({ ...input, size }, regionOf(after));
    });
    return () => cancelAnimationFrame(frame);
  });

  const overlay = $derived.by<Overlay | null>(() => {
    const events = { oncommit: () => session.commit(), oncancel: () => session.cancel() };
    if (tool === 'crop') {
      return {
        ...events,
        box: session.values.crop,
        bounds: full,
        ratio: cropRatio(cropChoice, session.source),
        shape: null,
        label: 'Crop area',
        onpreview: (crop) => session.preview({ crop })
      };
    }
    const { shape, shapeRatio, crop } = session.values;
    if (!placing || !shape) return null;
    const box = shapeBox(session.input);
    return {
      ...events,
      box: { ...box, x: box.x - crop.x, y: box.y - crop.y },
      bounds: { x: 0, y: 0, w: crop.w, h: crop.h },
      ratio: shapeRatio,
      shape,
      label: 'Shape',
      onpreview: (next) =>
        session.preview({ placement: { ...next, x: next.x + crop.x, y: next.y + crop.y } })
    };
  });

  /** The PNG as it is now. */
  async function png(): Promise<Blob> {
    session.commit();
    // An image that no tool has touched is handed back as it came.
    if (opened.original && session.untouched) return opened.original;
    const picture = compose(session.input);
    if (!picture) throw new ExportError(NOTHING);
    return toPng(picture);
  }

  async function take(action: 'download' | 'copy') {
    const name = `${fileName(session.name, 'PNG')}.png`;
    working = action;
    try {
      if (action === 'copy') {
        await copyPng(png);
        toasts.show('PNG copied');
      } else {
        download(await png(), name);
        toasts.show('PNG downloaded');
      }
    } catch (error) {
      if (!(error instanceof ExportError)) console.error(error);
      toasts.show(
        error instanceof ExportError
          ? error.message
          : 'The PNG could not be made. Try a smaller size.'
      );
    }
    working = null;
  }

  const choose = (next: Tool) => (tool = tool === next ? null : next);

  function keydown(event: KeyboardEvent) {
    if (event.defaultPrevented || event.altKey) return;
    const target = event.target as HTMLElement;
    if (target.closest('[role="dialog"], [role="menu"], [role="listbox"]')) return;
    const typing = target.matches(
      'textarea, input:not([type="range"], [type="checkbox"]), [contenteditable="true"]'
    );
    if (typing) return;
    const mod = event.ctrlKey || event.metaKey;
    const key = event.key.toLowerCase();

    if (mod && key === 'z' && !event.shiftKey) session.undo();
    else if (mod && (key === 'y' || (key === 'z' && event.shiftKey))) session.redo();
    else if (mod && (key === '=' || key === '+')) preview?.zoomTo(zoom * 1.25);
    else if (mod && key === '-') preview?.zoomTo(zoom / 1.25);
    else if (mod && event.code === 'Digit0') preview?.zoomTo(1);
    else if (mod) return;
    else if (event.shiftKey && event.code === 'Digit1') preview?.fit();
    else if (key === 'c') choose('crop');
    else if (key === 'x') holding = true;
    else if (key === 'escape') {
      if (!preview?.cancelDrag()) tool = null;
    } else if (key === 'enter' && tool && !target.closest('button, a')) tool = null;
    else return;
    event.preventDefault();
  }
</script>

<svelte:window
  onkeydown={keydown}
  onkeyup={(event) => {
    if (event.key.toLowerCase() === 'x') holding = false;
  }}
  onblur={() => (holding = false)}
/>

<div class="flex flex-wrap items-center gap-2 border-b border-border bg-panel px-4 py-2">
  <input
    class="ui-input !w-60"
    aria-label="Name"
    autocomplete="off"
    spellcheck="false"
    bind:value={session.name}
  />
  <IconButton
    label="Undo"
    shortcut="Ctrl+Z"
    disabled={!session.canUndo}
    onclick={() => session.undo()}
  >
    <Undo size={16} />
  </IconButton>
  <IconButton
    label="Redo"
    shortcut="Ctrl+Shift+Z"
    disabled={!session.canRedo}
    onclick={() => session.redo()}
  >
    <Redo size={16} />
  </IconButton>
  <div class="flex items-center">
    <IconButton label="Zoom out" onclick={() => preview?.zoomTo(zoom / 1.25)}>
      <Minus size={16} />
    </IconButton>
    <Button variant="ghost" class="min-w-16 tabular-nums" onclick={() => preview?.zoomTo(1)}>
      {Math.round(zoom * 100)}%
    </Button>
    <IconButton label="Zoom in" onclick={() => preview?.zoomTo(zoom * 1.25)}>
      <Plus size={16} />
    </IconButton>
    <Button variant="ghost" onclick={() => preview?.fit()}>Fit</Button>
  </div>
  <div class="ml-auto flex flex-wrap gap-2">
    <Button onclick={onopen}>Open another</Button>
    <PasteButton {onfiles} />
    <Button loading={working === 'copy'} disabled={working !== null} onclick={() => take('copy')}>
      Copy
    </Button>
    <Button
      variant={session.isCut ? 'primary' : 'secondary'}
      loading={working === 'download'}
      disabled={working !== null}
      onclick={() => take('download')}
    >
      Download PNG
    </Button>
  </div>
</div>

<div class="flex min-h-0 flex-1 flex-col-reverse md:flex-row">
  <aside
    class="flex max-h-1/2 shrink-0 flex-col gap-3 overflow-y-auto border-border bg-panel p-3 max-md:border-t md:max-h-none md:w-72 md:border-r"
    aria-label="Tools"
  >
    <CutoutToolbar {session} bind:compare />
    <div class="flex gap-1">
      {#each TOOLS as { id, label, icon: Icon } (id)}
        <Button
          class="flex-1 aria-pressed:!border-accent aria-pressed:shadow-[inset_0_0_0_1px_var(--accent)]"
          aria-pressed={tool === id}
          onclick={() => choose(id)}
        >
          <Icon size={16} aria-hidden="true" />
          {label}
        </Button>
      {/each}
    </div>
    <label class="flex min-h-(--control-h) cursor-pointer items-center gap-2">
      <input
        type="checkbox"
        checked={session.values.trim}
        onchange={(e) => session.change({ trim: e.currentTarget.checked })}
      />
      Trim empty edges
    </label>

    {#if tool === 'crop'}
      <CropPanel {session} bind:choice={cropChoice} />
    {:else if tool === 'shape'}
      <ShapePanel {session} />
    {:else if tool === 'size'}
      <SizePanel {session} />
    {/if}

    <div class="mt-auto flex flex-col gap-2 border-t border-border pt-3">
      <div role="group" aria-label="Preview background">
        <span class="ui-label">Preview background</span>
        <div class="mt-1 flex flex-wrap gap-1">
          {#each BACKGROUNDS as { kind, label } (kind)}
            <Button
              class="!px-2 text-xs aria-pressed:!border-accent aria-pressed:shadow-[inset_0_0_0_1px_var(--accent)]"
              aria-pressed={session.background.kind === kind}
              onclick={() => (session.background = { ...session.background, kind })}
            >
              {label}
            </Button>
          {/each}
        </div>
      </div>
      {#if session.background.kind === 'colour'}
        <ColorField
          label="Background colour"
          alpha={false}
          value={session.background.colour}
          onpreview={(colour) => (session.background = { kind: 'colour', colour })}
        />
      {/if}
    </div>
  </aside>

  <div class="relative min-h-64 min-w-0 flex-1">
    {#if shown}
      <Preview
        bind:this={preview}
        bind:zoom
        picture={shown.picture}
        full={shown.full}
        {before}
        whole={holding}
        background={session.background}
        {overlay}
      />
      <p
        class="pointer-events-none absolute bottom-2 left-2 rounded-control bg-panel px-2 py-1 text-xs text-muted tabular-nums"
        role="status"
      >
        {shown.full.width} × {shown.full.height} px
        {#if opened.scaled}
          · Scaled down to {session.source.width} × {session.source.height} on opening
        {/if}
      </p>
    {:else if shown === null}
      <p class="grid size-full place-items-center p-8 text-center" role="status">
        There is nothing left to show: every pixel is transparent. Undo, or open another image.
      </p>
    {/if}
  </div>
</div>
