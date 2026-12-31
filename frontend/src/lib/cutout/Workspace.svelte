<script lang="ts">
  // The open image: the tools, the preview, and what takes the picture out.

  import Brush from '@lucide/svelte/icons/brush';
  import Crop from '@lucide/svelte/icons/crop';
  import Minus from '@lucide/svelte/icons/minus';
  import Plus from '@lucide/svelte/icons/plus';
  import Redo from '@lucide/svelte/icons/redo-2';
  import Scaling from '@lucide/svelte/icons/scaling';
  import Shapes from '@lucide/svelte/icons/shapes';
  import Lightbulb from '@lucide/svelte/icons/lightbulb';
  import Undo from '@lucide/svelte/icons/undo-2';
  import Wand from '@lucide/svelte/icons/wand-sparkles';
  import { onDestroy, tick, untrack } from 'svelte';
  import { ExportError } from '#lib/editor/export/errors.ts';
  import { fileName } from '#lib/editor/export/fileName.ts';
  import { copyPng, download } from '#lib/editor/export/save.ts';
  import PasteButton from '#lib/intake/PasteButton.svelte';
  import Button from '#lib/ui/Button.svelte';
  import ColorField from '#lib/ui/ColorField.svelte';
  import IconButton from '#lib/ui/IconButton.svelte';
  import { toasts } from '#lib/ui/toasts.svelte.ts';
  import { cropRatio, overlap, type CropRatio } from './boxes.ts';
  import { nextSize, type Brush as BrushSettings } from './brush.ts';
  import BrushTool from './BrushTool.svelte';
  import {
    compose,
    cut,
    insert,
    markRemoved,
    regionOf,
    shapeBox,
    type ComposeInput,
    type Pixels,
    type Size
  } from './compose.ts';
  import CropPanel from './CropPanel.svelte';
  import CutoutToolbar from './CutoutToolbar.svelte';
  import { toPng, type Opened } from './files.ts';
  import { autoSuggest } from './autoSuggest.svelte.ts';
  import { MagicWand } from './magicWand.svelte.ts';
  import { MAX_PHOTO_BYTES } from '#lib/intake/files.ts';
  import Preview, { type Overlay, type Painter, type Picker } from './Preview.svelte';
  import { MAX_SOURCE_SIDE, type CutoutSession } from './session.svelte.ts';
  import type { Saving } from './saving.svelte.ts';
  import ShapePanel from './ShapePanel.svelte';
  import SizePanel from './SizePanel.svelte';
  import Suggestions from './Suggestions.svelte';
  import { Suggesting } from './suggesting.svelte.ts';
  import WandTool from './WandTool.svelte';

  type Props = {
    session: CutoutSession;
    opened: Opened;
    /** Another image, pasted or picked. */
    onfiles?: (files: File[]) => void;
    onopen?: () => void;
    /**
     * Set for a photo of a design. It has to keep its size and proportions there, so only the tools
     * that take parts away are offered.
     */
    forDesign?: { applying: boolean; onapply: () => void; oncancel: () => void };
    /** Set where the picture can be saved to My PNGs. */
    saving?: Saving;
  };

  let { session, opened, onfiles, onopen, forDesign, saving }: Props = $props();

  type Tool = 'brush' | 'wand' | 'crop' | 'shape' | 'size';
  const TOOLS = [
    { id: 'brush', label: 'Brush', icon: Brush },
    { id: 'wand', label: 'Wand', icon: Wand },
    { id: 'crop', label: 'Crop', icon: Crop },
    { id: 'shape', label: 'Shape', icon: Shapes },
    { id: 'size', label: 'Size', icon: Scaling }
  ] as const;
  const tools = $derived(TOOLS.filter(({ id }) => !forDesign || id === 'brush' || id === 'wand'));
  const BACKGROUNDS = [
    { kind: 'checkerboard', label: 'Checkerboard' },
    { kind: 'white', label: 'White' },
    { kind: 'black', label: 'Black' },
    { kind: 'colour', label: 'Colour' }
  ] as const;
  const NOTHING = 'There is nothing to save: every pixel is transparent.';

  let tool = $state<Tool | null>(null);
  let cropChoice = $state<CropRatio>('free');
  let brush = $state.raw<BrushSettings>({
    // One that suits the image, whatever its size.
    size: untrack(() =>
      Math.max(10, Math.round(Math.max(session.source.width, session.source.height) / 20))
    ),
    hardness: 100,
    mode: 'erase'
  });
  const wand = new MagicWand(untrack(() => session));
  onDestroy(() => wand.destroy());

  const suggesting = new Suggesting(untrack(() => session));
  onDestroy(() => suggesting.close());
  /** Whether the background is being removed. */
  let removing = $state(false);
  // In a design, the shape and the size of a photo belong to the design.
  if (untrack(() => autoSuggest.on && !forDesign)) void suggesting.start();

  /** Changes when a tool is used. */
  const used = $derived([tool, session.lastStep, session.isChanging, removing] as const);
  let usedBefore = untrack(() => used);
  $effect(() => {
    // A removal that ends without a result has used nothing.
    const isSame = used.every((part, i) => part === usedBefore[i] || (i === 3 && !part));
    usedBefore = used;
    if (!isSame) untrack(() => suggesting.close());
  });

  function openSuggestions(event: MouseEvent) {
    // A button that was clicked would get the Enter that uses the suggestion.
    if (event.detail > 0) (event.currentTarget as HTMLElement).blur();
    open(null);
    // First what closes the suggestions because of the tool.
    void tick().then(() => suggesting.find());
  }

  function useSuggestion() {
    const kind = suggesting.shown?.use.kind;
    if (!kind) return;
    if (!suggesting.use()) {
      toasts.show(
        kind === 'shape' ? 'It has this shape already' : 'The background is clear already'
      );
      return;
    }
    toasts.show(kind === 'shape' ? 'Shape applied' : 'Background removed', {
      label: 'Undo',
      run: () => session.undo()
    });
  }
  let showRemoved = $state(false);
  /** Whether Alt is held, which switches what the brush and the wand do. */
  let alt = $state(false);
  let preview = $state<ReturnType<typeof Preview>>();
  let zoom = $state(1);
  let working = $state<'download' | 'copy' | null>(null);
  /** Before and after, with a line across the picture. */
  let compare = $state(false);
  /** Whether X is held, which shows the picture as it was. */
  let holding = $state(false);
  const comparing = $derived((compare || holding) && session.isCut);

  const otherMode = (switched: boolean) =>
    !switched ? brush.mode : brush.mode === 'erase' ? 'restore' : 'erase';

  const otherWandMode = (switched: boolean) =>
    !switched ? wand.mode : wand.mode === 'remove' ? 'restore' : 'remove';
  /** Whether the tool takes away or brings back parts, and so works on the crop, pixel by pixel. */
  const masking = $derived(tool === 'brush' || tool === 'wand');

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

  /**
   * What the preview shows. While a box is dragged, that is the picture under the box. The brush
   * and the wand work on the crop, pixel by pixel.
   */
  function shownInput(input: ComposeInput): ComposeInput {
    const plain = { shape: null, placement: null, size: null, trim: false };
    // A suggestion is for the whole image.
    if (tool === 'crop' || suggesting.shown) return { ...input, ...plain, crop: full };
    if (placing || masking) return { ...input, ...plain };
    return input;
  }

  /** Changes only when the preview must be made again, so that a dragged box costs nothing. */
  const settingsKey = $derived.by(() => {
    const rest = { ...shownInput(session.settings), source: null, mask: null };
    return JSON.stringify([rest, session.values.edges, masking && { showRemoved }]);
  });
  const shownKey = $derived(`${session.maskVersion} ${settingsKey}`);

  /** The preview, and the size the picture really has. `null`: there is nothing in it. */
  let shown = $state.raw<{ picture: Pixels; full: Size } | null | undefined>(undefined);
  /** The settings that `shown` was made with. */
  let drawnKey = $state('');

  /** The crop as the brush and the wand work on it. Only where the mask changed, if nothing else did. */
  function drawMasked(key: string) {
    const changed = session.takeChanged();
    const { crop } = session.values;
    const input = session.input;
    const draw = (area: typeof crop) =>
      showRemoved ? markRemoved({ ...input, source: session.source }, area) : cut(input, area);
    if (!shown || drawnKey !== key) {
      const picture = draw(crop);
      shown = { picture, full: picture };
      return;
    }
    const area = changed && overlap(changed, crop);
    if (!area) return;
    const part = draw(area);
    insert(shown.picture, part, area.x - crop.x, area.y - crop.y);
    preview?.redraw(part, area.x - crop.x, area.y - crop.y);
  }

  $effect(() => {
    void shownKey;
    const key = settingsKey;
    // Once per frame, however often a slider moves.
    const frame = requestAnimationFrame(() => {
      if (masking) {
        drawMasked(key);
        drawnKey = key;
        return;
      }
      drawnKey = key;
      session.takeChanged();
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

  const painter = $derived.by<Painter | null>(() => {
    if (tool !== 'brush') return null;
    const { crop } = session.values;
    const onImage = (point: { x: number; y: number }) => ({
      x: point.x + crop.x,
      y: point.y + crop.y
    });
    return {
      size: brush.size,
      onstart: (point, event) => {
        session.startStroke({ ...brush, mode: otherMode(onlyAlt(event)) });
        session.paint([onImage(point)]);
      },
      onpaint: (points) => session.paint(points.map(onImage)),
      onend: () => session.commit(),
      oncancel: () => session.cancel()
    };
  });

  const pick = $derived.by<Picker | null>(() => {
    if (tool !== 'wand') return null;
    const { crop } = session.values;
    return (point, event) => {
      if (point.x < 0 || point.y < 0 || point.x >= crop.w || point.y >= crop.h) return;
      const onImage = { x: point.x + crop.x, y: point.y + crop.y };
      void wand.clickAt(onImage, otherWandMode(onlyAlt(event)));
    };
  });

  function undo() {
    // A click that is still being worked out is what there is to take back.
    if (!wand.cancel()) session.undo();
  }

  function redo() {
    wand.cancel();
    session.redo();
  }

  /** The PNG as it is now. With `maxBytes` it gets as many pixels as fit into that. */
  async function png(maxBytes = Infinity): Promise<Blob> {
    session.commit();
    // An image that no tool has touched is handed back as it came.
    const { original } = opened;
    if (original && session.untouched && original.size <= maxBytes) return original;
    const picture = compose(session.input);
    if (!picture) throw new ExportError(NOTHING);
    return toPng(picture, maxBytes);
  }

  let nameField = $state<HTMLInputElement>();
  let nameMissing = $state(false);
  const nameNote = $props.id();

  $effect(() => saving?.follow());

  /** Saves to My PNGs. Resolves to whether that worked. */
  export async function save(): Promise<boolean> {
    if (!saving) return false;
    const saved = !!session.name.trim() && (await saving.save(() => png(MAX_PHOTO_BYTES)));
    nameMissing = !saved && !session.name.trim();
    if (nameMissing) nameField?.focus();
    return saved;
  }

  async function take(action: 'download' | 'copy') {
    const name = `${fileName(session.name, 'PNG')}.png`;
    working = action;
    try {
      if (action === 'copy') {
        await copyPng(() => png());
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

  function open(next: Tool | null) {
    // A stroke or a drag that is still going on ends with its tool.
    if (tool !== next) {
      session.commit();
      wand.cancel();
    }
    tool = next;
  }
  const choose = (next: Tool) => open(tool === next ? null : next);

  function useBrush(mode: BrushSettings['mode']) {
    open('brush');
    brush = { ...brush, mode };
  }

  const resize = (by: -1 | 1) => (brush = { ...brush, size: nextSize(brush.size, by) });

  /** Whether Alt is held on its own: with Ctrl it is AltGr, which types characters. */
  const onlyAlt = (event: MouseEvent | KeyboardEvent) =>
    event.altKey && !event.ctrlKey && !event.metaKey;

  /** The pressed letter. Greek, Cyrillic and others have no Latin one, so there its place counts. */
  function letterOf({ key, code }: KeyboardEvent): string {
    const place = key.length === 1 && key > '\x7f' ? /^Key([A-Z])$/.exec(code)?.[1] : undefined;
    return (place ?? key).toLowerCase();
  }

  /** Whether Enter presses what has the focus. On a small preview it uses that suggestion. */
  const presses = (target: HTMLElement) =>
    !!target.closest('button, a') && !target.closest('[data-suggestion]');

  const isSave = (event: KeyboardEvent) =>
    (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && letterOf(event) === 's';

  function keydown(event: KeyboardEvent) {
    if (!onlyAlt(event)) alt = false;
    if (event.defaultPrevented) return;
    const target = event.target as HTMLElement;
    if (target.closest('[role="dialog"], [role="menu"], [role="listbox"]')) return;
    // Also while the name is typed: the browser would save the page.
    if (saving && isSave(event)) {
      event.preventDefault();
      if (!event.repeat) void save();
      return;
    }
    const typing = target.matches(
      'textarea, input:not([type="range"], [type="checkbox"]), [contenteditable="true"]'
    );
    if (typing) return;
    if (event.key === 'Alt' && onlyAlt(event) && masking) {
      alt = true;
      // Windows would go to the menu of the browser.
      event.preventDefault();
    }
    if (event.altKey) return;
    const mod = event.ctrlKey || event.metaKey;
    const key = letterOf(event);

    if (mod && key === 'z' && !event.shiftKey) undo();
    else if (mod && (key === 'y' || (key === 'z' && event.shiftKey))) redo();
    else if (mod && (key === '=' || key === '+')) preview?.zoomTo(zoom * 1.25);
    else if (mod && key === '-') preview?.zoomTo(zoom / 1.25);
    else if (mod && event.code === 'Digit0') preview?.zoomTo(1);
    else if (mod) return;
    else if (event.shiftKey && event.code === 'Digit1') preview?.fit();
    else if (key === 'c' && !forDesign) choose('crop');
    else if (key === 'b') useBrush('erase');
    else if (key === 'r') useBrush('restore');
    else if (key === 'w') choose('wand');
    else if (tool === 'brush' && event.code === 'BracketLeft') resize(-1);
    else if (tool === 'brush' && event.code === 'BracketRight') resize(1);
    else if (key === 'x') holding = true;
    else if (key === 'escape' && suggesting.open) suggesting.close();
    else if (key === 'enter' && suggesting.shown && !presses(target)) useSuggestion();
    else if (key === 'escape') {
      if (!preview?.cancelDrag()) open(null);
    } else if (key === 'enter' && tool && !target.closest('button, a')) open(null);
    else return;
    event.preventDefault();
  }
</script>

<svelte:window
  onkeydown={keydown}
  onkeyup={(event) => {
    if (letterOf(event) === 'x') holding = false;
    if (event.key === 'Alt') {
      if (alt) event.preventDefault();
      alt = false;
    }
  }}
  onblur={() => (holding = alt = false)}
/>

<div class="flex flex-wrap items-center gap-2 border-b border-border bg-panel px-4 py-2">
  <div class="w-60">
    <input
      bind:this={nameField}
      class="ui-input"
      aria-label="Name"
      aria-invalid={nameMissing ? true : undefined}
      aria-describedby={nameMissing ? nameNote : undefined}
      autocomplete="off"
      spellcheck="false"
      bind:value={session.name}
      oninput={() => (nameMissing = false)}
    />
    {#if nameMissing}
      <p id={nameNote} class="text-xs text-danger" role="alert">Enter a name to save it.</p>
    {/if}
  </div>
  <IconButton
    label="Undo"
    shortcut="Ctrl+Z"
    disabled={!session.canUndo && !wand.pending}
    onclick={undo}
  >
    <Undo size={16} />
  </IconButton>
  <IconButton label="Redo" shortcut="Ctrl+Shift+Z" disabled={!session.canRedo} onclick={redo}>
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
    {#if onopen}<Button onclick={onopen}>Open another</Button>{/if}
    {#if onfiles}<PasteButton {onfiles} />{/if}
    <Button loading={working === 'copy'} disabled={working !== null} onclick={() => take('copy')}>
      Copy
    </Button>
    {#if saving}
      <Button loading={saving.busy} title="Save to My PNGs (Ctrl+S)" onclick={save}>Save</Button>
    {/if}
    <Button
      variant={session.isCut && !forDesign ? 'primary' : 'secondary'}
      loading={working === 'download'}
      disabled={working !== null}
      onclick={() => take('download')}
    >
      Download PNG
    </Button>
    {#if forDesign}
      <Button onclick={forDesign.oncancel}>Cancel</Button>
      <Button variant="primary" loading={forDesign.applying} onclick={forDesign.onapply}>
        Apply
      </Button>
    {/if}
  </div>
</div>

<div class="flex min-h-0 flex-1 flex-col-reverse md:flex-row">
  <aside
    class="flex max-h-1/2 shrink-0 flex-col gap-3 overflow-y-auto border-border bg-panel p-3 max-md:border-t md:max-h-none md:w-72 md:border-r"
    aria-label="Tools"
  >
    <CutoutToolbar {session} bind:compare bind:removing />
    {#if !forDesign}
      <div class="flex flex-col border-b border-border pb-3">
        <Button disabled={shown === null} onclick={openSuggestions}>
          <Lightbulb size={16} aria-hidden="true" />
          Suggestions
        </Button>
        <label class="flex min-h-(--control-h) cursor-pointer items-center gap-2">
          <input
            type="checkbox"
            role="switch"
            checked={autoSuggest.on}
            onchange={(e) => {
              autoSuggest.on = e.currentTarget.checked;
              // Nothing more is sent from here on.
              if (!autoSuggest.on && suggesting.searching) suggesting.close();
            }}
          />
          Suggest automatically
        </label>
      </div>
    {/if}
    <div class="grid grid-cols-2 gap-1">
      {#each tools as { id, label, icon: Icon } (id)}
        <Button
          class="aria-pressed:!border-accent aria-pressed:shadow-[inset_0_0_0_1px_var(--accent)]"
          aria-pressed={tool === id}
          onclick={() => choose(id)}
        >
          <Icon size={16} aria-hidden="true" />
          {label}
        </Button>
      {/each}
    </div>
    {#if !forDesign}
      <label class="flex min-h-(--control-h) cursor-pointer items-center gap-2">
        <input
          type="checkbox"
          checked={session.values.trim}
          onchange={(e) => session.change({ trim: e.currentTarget.checked })}
        />
        Trim empty edges
      </label>
    {/if}

    {#if tool === 'brush'}
      <BrushTool bind:brush bind:showRemoved mode={otherMode(alt)} />
    {:else if tool === 'wand'}
      <WandTool {wand} bind:showRemoved mode={otherWandMode(alt)} />
    {:else if tool === 'crop'}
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

  <div class="flex min-h-64 min-w-0 flex-1 flex-col">
    <Suggestions {suggesting} source={session.source} onuse={useSuggestion} />
    <div class="relative min-h-0 flex-1">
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
          outline={drawnKey === settingsKey ? suggesting.shown?.outline : null}
          {painter}
          onpick={pick}
          busy={wand.busy}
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
</div>
