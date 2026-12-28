<script lang="ts">
  // Exact size, position and angle of the selected items.

  import Link from '@lucide/svelte/icons/link';
  import Unlink from '@lucide/svelte/icons/unlink';
  import { fromPx, toPx, type Unit } from '#lib/doc/geometry.ts';
  import { canTransform, updateItems } from '#lib/doc/ops.ts';
  import IconButton from '#lib/ui/IconButton.svelte';
  import { fitNumber, parseNumber } from '#lib/ui/number.ts';
  import NumberField from '#lib/ui/NumberField.svelte';
  import Select from '#lib/ui/Select.svelte';
  import { sliding } from '../sliding.ts';
  import { getEditor } from '../store.svelte.ts';
  import { geometryOf, MIN_ITEM_SIDE, parseLength, setPosition, setSize } from './properties.ts';
  import type { SectionProps } from './sections.ts';
  import { settings, UNITS } from './settings.svelte.ts';

  let { items }: SectionProps = $props();

  const store = getEditor();

  const free = $derived(items.some(canTransform));
  const geometry = $derived(geometryOf(items, store.live));
  const unit = $derived(settings.unit);

  /** What one step of an arrow key or of a drag on a label is, in each unit. */
  const STEPS: Record<Unit, number> = { px: 1, cm: 0.01, mm: 0.1, inch: 0.01 };

  const step = $derived(toPx(STEPS[unit], unit, store.doc.dpi));
  const format = (px: number) =>
    `${fitNumber(fromPx(px, unit, store.doc.dpi), { precision: 2 })} ${unit}`;
  const parse = (text: string) => parseLength(text, unit, store.doc.dpi);

  // The panel makes this section anew for another selection, so these are its items for good.
  const ids = store.selection;
  const x = sliding(store, 'Move', (doc, value) => setPosition(doc, ids, 'x', value));
  const y = sliding(store, 'Move', (doc, value) => setPosition(doc, ids, 'y', value));
  const w = sliding(store, 'Resize', (doc, value) =>
    setSize(doc, ids, 'w', value, settings.keepRatio)
  );
  const h = sliding(store, 'Resize', (doc, value) =>
    setSize(doc, ids, 'h', value, settings.keepRatio)
  );
  const rotation = sliding(store, 'Rotate', (doc, value) =>
    updateItems(doc, ids, { rotation: value })
  );
</script>

<div
  role="group"
  aria-label="Size and position"
  title={free ? undefined : 'Locked. Unlock to move, resize or rotate.'}
>
  <h3 class="ui-label mb-1">Size and position</h3>
  <div class="grid grid-cols-2 gap-2">
    {#each [['X', 'x', x], ['Y', 'y', y]] as const as [label, key, events] (key)}
      <NumberField
        {label}
        value={geometry[key]}
        mixed={Number.isNaN(geometry[key])}
        disabled={!free}
        {step}
        {format}
        {parse}
        {...events}
      />
    {/each}
    {#each [['W', 'w', w], ['H', 'h', h]] as const as [label, key, events] (key)}
      <NumberField
        {label}
        value={geometry[key]}
        mixed={Number.isNaN(geometry[key])}
        min={MIN_ITEM_SIDE}
        disabled={!free}
        {step}
        {format}
        {parse}
        {...events}
      />
    {/each}
    <NumberField
      label="Rotation"
      format={(degrees) => `${fitNumber(degrees, { precision: 2 })}°`}
      parse={(text) => parseNumber(text, '°')}
      value={geometry.rotation}
      mixed={Number.isNaN(geometry.rotation)}
      disabled={!free}
      {...rotation}
    />
    <div class="self-end">
      <IconButton
        label="Lock ratio"
        pressed={settings.keepRatio}
        disabled={!free}
        onclick={() => (settings.keepRatio = !settings.keepRatio)}
      >
        {#if settings.keepRatio}<Link size={16} />{:else}<Unlink size={16} />{/if}
      </IconButton>
    </div>
  </div>
  <div class="mt-2">
    <Select
      label="Unit"
      bind:value={() => settings.unit, (unit) => (settings.unit = unit)}
      items={UNITS.map((unit) => ({ value: unit, label: unit }))}
    />
  </div>
</div>
