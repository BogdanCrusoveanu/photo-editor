<script lang="ts">
  // The design itself, when nothing is selected: its shape, size and background.

  import Link from '@lucide/svelte/icons/link';
  import Unlink from '@lucide/svelte/icons/unlink';
  import { fromPx, toPx } from '#lib/doc/geometry.ts';
  import { MAX_SIDE, MIN_SIDE, PRESETS, shapeChoice } from '#lib/doc/presets.ts';
  import {
    applyPreset,
    backgroundAs,
    designShapeName,
    presetSize,
    setBackground,
    setDesignShape,
    setDesignSide,
    setDpi,
    setLockRatio,
    type DesignSize,
    type ResizeMode
  } from '#lib/doc/resizeDoc.ts';
  import type { Fill } from '#lib/doc/types.ts';
  import Button from '#lib/ui/Button.svelte';
  import ColorField from '#lib/ui/ColorField.svelte';
  import IconButton from '#lib/ui/IconButton.svelte';
  import { fitNumber } from '#lib/ui/number.ts';
  import NumberField from '#lib/ui/NumberField.svelte';
  import Select from '#lib/ui/Select.svelte';
  import Slider from '#lib/ui/Slider.svelte';
  import { sliding } from '../sliding.ts';
  import { getEditor } from '../store.svelte.ts';
  import { parseLength } from './properties.ts';
  import { settings, STEPS, UNITS } from './settings.svelte.ts';
  import ShapePicker from './ShapePicker.svelte';

  const store = getEditor();

  const doc = $derived(store.doc);
  const background = $derived(doc.background);
  const shape = $derived(designShapeName(doc));
  const oneSide = $derived(shape !== undefined && shapeChoice(shape).oneSide);
  const unit = $derived(settings.unit);

  const step = $derived(toPx(STEPS[unit], unit, doc.dpi));
  const format = (px: number) =>
    `${fitNumber(fromPx(px, unit, doc.dpi), { precision: 2 })} ${unit}`;
  const parse = (text: string) => parseLength(text, unit, doc.dpi);

  const sideEvents = (side: keyof DesignSize) =>
    sliding(store, 'Resize design', (from, px) =>
      setDesignSide(from, side, px, settings.resizeMode)
    );
  const width = sideEvents('width');
  const height = sideEvents('height');
  const dpi = sliding(store, 'Change DPI', setDpi);

  /** One colour or number of the background, while it is picked. */
  const filling = <T,>(change: (fill: Fill, value: T) => Fill) =>
    sliding<T>(store, 'Change background', (from, value) =>
      setBackground(from, change(from.background, value))
    );
  const color = filling((fill, color: string) =>
    fill.kind === 'solid' ? { ...fill, color } : fill
  );
  const from = filling((fill, from: string) => (fill.kind === 'linear' ? { ...fill, from } : fill));
  const to = filling((fill, to: string) => (fill.kind === 'linear' ? { ...fill, to } : fill));
  const angle = filling((fill, angle: number) =>
    fill.kind === 'linear' ? { ...fill, angle } : fill
  );

  const modes: { value: ResizeMode; label: string }[] = [
    { value: 'keep', label: 'Keep items as they are' },
    { value: 'scale', label: 'Scale items with the design' }
  ];
  const fills: { value: Fill['kind']; label: string }[] = [
    { value: 'none', label: 'Transparent' },
    { value: 'solid', label: 'Colour' },
    { value: 'linear', label: 'Gradient' }
  ];
</script>

<div class="flex flex-col gap-4">
  <p class="text-muted tabular-nums">Design, {doc.width} × {doc.height} px</p>

  <label class="flex min-h-(--control-h) cursor-pointer items-center gap-2">
    <input type="checkbox" bind:checked={() => settings.snap, (snap) => (settings.snap = snap)} />
    Snap to guides
  </label>

  <fieldset>
    <legend class="ui-label mb-1">When the size changes</legend>
    {#each modes as mode (mode.value)}
      <label class="flex min-h-(--control-h) cursor-pointer items-center gap-2">
        <input
          type="radio"
          name="resize-mode"
          value={mode.value}
          checked={settings.resizeMode === mode.value}
          onchange={() => (settings.resizeMode = mode.value)}
        />
        {mode.label}
      </label>
    {/each}
  </fieldset>

  <div role="group" aria-label="Shape">
    <h3 class="ui-label mb-1">Shape</h3>
    <ShapePicker
      value={shape}
      onchoose={(choice) =>
        store.commit('Change shape', (doc) => setDesignShape(doc, choice, settings.resizeMode))}
    />
  </div>

  <div role="group" aria-label="Size">
    <h3 class="ui-label mb-1">Size</h3>
    <div class="grid grid-cols-2 items-start gap-2">
      <NumberField
        label={oneSide ? (shape === 'circle' ? 'Diameter' : 'Side') : 'Width'}
        value={doc.width}
        min={MIN_SIDE}
        max={MAX_SIDE}
        {step}
        {format}
        {parse}
        {...width}
      />
      {#if !oneSide}
        <NumberField
          label="Height"
          value={doc.height}
          min={MIN_SIDE}
          max={MAX_SIDE}
          {step}
          {format}
          {parse}
          {...height}
        />
        <div>
          <IconButton
            label="Lock ratio"
            pressed={doc.lockRatio}
            onclick={() =>
              store.commit(doc.lockRatio ? 'Unlock ratio' : 'Lock ratio', (doc) =>
                setLockRatio(doc, !doc.lockRatio)
              )}
          >
            {#if doc.lockRatio}<Link size={16} />{:else}<Unlink size={16} />{/if}
          </IconButton>
        </div>
      {/if}
    </div>
    <div class="mt-2 flex flex-col gap-2">
      <Select
        label="Unit"
        bind:value={() => settings.unit, (unit) => (settings.unit = unit)}
        items={UNITS.map((unit) => ({ value: unit, label: unit }))}
      />
      <NumberField label="DPI" value={doc.dpi} min={1} max={2400} precision={0} {...dpi} />
    </div>
  </div>

  <div role="group" aria-label="Presets">
    <h3 class="ui-label mb-1">Presets</h3>
    <div class="flex flex-wrap gap-1">
      {#each PRESETS as preset (preset.label)}
        {const size = $derived(presetSize(preset))}
        <Button
          class="!px-2 text-xs aria-pressed:!border-accent aria-pressed:text-accent"
          aria-pressed={shape === preset.shape &&
            doc.width === size.width &&
            doc.height === size.height}
          onclick={() =>
            store.commit('Apply preset', (doc) => applyPreset(doc, preset, settings.resizeMode))}
        >
          {preset.label}
        </Button>
      {/each}
    </div>
  </div>

  <div role="group" aria-label="Background" class="flex flex-col items-start gap-2">
    <Select
      label="Background"
      items={fills}
      bind:value={
        () => background.kind,
        (kind) =>
          store.commit('Change background', (doc) =>
            setBackground(doc, backgroundAs(doc.background, kind))
          )
      }
    />
    {#if background.kind === 'solid'}
      <ColorField label="Background colour" value={background.color} {...color} />
    {:else if background.kind === 'linear'}
      <ColorField label="From" value={background.from} {...from} />
      <ColorField label="To" value={background.to} {...to} />
      <div class="w-full">
        <Slider
          label="Angle"
          value={background.angle}
          max={359}
          defaultValue={180}
          format={(degrees) => `${degrees}°`}
          {...angle}
        />
      </div>
    {/if}
  </div>
</div>
