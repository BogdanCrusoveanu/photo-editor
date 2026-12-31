<script lang="ts">
  import { goto } from '$app/navigation';
  import { resolve } from '$app/paths';
  import { createDesign, failure } from '#lib/dashboard/designs.svelte.ts';
  import ShapeDrawing from '#lib/dashboard/ShapeDrawing.svelte';
  import { PRESETS, SHAPES, shapeChoice, type Unit } from '#lib/doc/presets.ts';
  import Button from '#lib/ui/Button.svelte';
  import ColorField from '#lib/ui/ColorField.svelte';
  import NumberField from '#lib/ui/NumberField.svelte';
  import Select from '#lib/ui/Select.svelte';
  import { toasts } from '#lib/ui/toasts.svelte.ts';
  import { NewDesign, type Background } from './form.svelte.ts';

  /** `oncreated` hears of the design before it opens. */
  let { oncreated }: { oncreated?: (id: string) => void } = $props();

  const form = new NewDesign();
  let creating = $state(false);

  const units: { value: Unit; label: string }[] = [
    { value: 'px', label: 'px' },
    { value: 'cm', label: 'cm' },
    { value: 'mm', label: 'mm' },
    { value: 'inch', label: 'inch' }
  ];
  const backgrounds: { value: Background; label: string }[] = [
    { value: 'transparent', label: 'Transparent' },
    { value: 'white', label: 'White' },
    { value: 'color', label: 'Colour' }
  ];

  const size = $derived({
    unit: form.unit === 'inch' ? 'in' : form.unit,
    precision: form.unit === 'px' ? 0 : 2,
    step: form.unit === 'px' || form.unit === 'mm' ? 1 : 0.1
  });
  const pixels = $derived(form.pixels);
  const fill = $derived(form.fill);

  async function create(event: SubmitEvent) {
    event.preventDefault();
    if (!form.valid || creating) return;
    creating = true;
    try {
      const { id } = await createDesign(form.doc());
      form.remember();
      oncreated?.(id);
      await goto(resolve('/design/[id]', { id }));
    } catch (error) {
      toasts.show(failure(error));
    } finally {
      creating = false;
    }
  }
</script>

<form class="flex flex-col gap-4" onsubmit={create} novalidate>
  <div class="h-36 rounded-control bg-bg p-3">
    <ShapeDrawing
      shape={shapeChoice(form.shape).shape}
      width={Math.max(1, pixels.width)}
      height={Math.max(1, pixels.height)}
      fill={fill.kind === 'solid' ? fill.color : null}
    />
  </div>

  <fieldset>
    <legend class="ui-label mb-1">Shape</legend>
    <div class="grid grid-cols-3 gap-1">
      {#each SHAPES as choice (choice.id)}
        <label
          class="ui-button !justify-start !gap-1 !px-1 text-xs has-checked:!border-accent has-checked:shadow-[inset_0_0_0_1px_var(--accent)] has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent"
        >
          <input
            class="sr-only"
            type="radio"
            name="shape"
            value={choice.id}
            checked={form.shape === choice.id}
            onchange={() => form.setShape(choice.id)}
          />
          <span class="size-4 shrink-0">
            <ShapeDrawing shape={choice.shape} width={choice.oneSide ? 12 : 16} height={12} />
          </span>
          {choice.label}
        </label>
      {/each}
    </div>
  </fieldset>

  <fieldset>
    <legend class="ui-label mb-1">Size</legend>
    <div class="grid grid-cols-2 items-start gap-2">
      {#if form.oneSide}
        <NumberField
          label={form.shape === 'circle' ? 'Diameter' : 'Side'}
          value={form.width}
          {...size}
          error={form.error('width')}
          onpreview={(value) => form.setWidth(value)}
        />
      {:else}
        <NumberField
          label="Width"
          value={form.width}
          {...size}
          error={form.error('width')}
          onpreview={(value) => form.setWidth(value)}
        />
        <NumberField
          label="Height"
          value={form.height}
          {...size}
          error={form.error('height')}
          onpreview={(value) => form.setHeight(value)}
        />
      {/if}
    </div>
    <div class="mt-2 flex flex-wrap items-end gap-2">
      <Select
        label="Unit"
        items={units}
        bind:value={() => form.unit, (unit) => form.setUnit(unit)}
      />
      {#if form.unit !== 'px'}
        <div class="w-24">
          <NumberField label="DPI" bind:value={form.dpi} min={1} max={2400} precision={0} />
        </div>
      {/if}
    </div>
    {#if !form.oneSide}
      <label class="mt-2 flex min-h-(--control-h) cursor-pointer items-center gap-2">
        <input
          type="checkbox"
          checked={form.lock}
          onchange={(event) => form.setLock(event.currentTarget.checked)}
        />
        Keep the ratio of width to height
      </label>
    {/if}
    <p class="mt-1 text-xs text-muted tabular-nums" aria-live="polite">
      {#if pixels.width > 0 && pixels.height > 0}{pixels.width} × {pixels.height} px{/if}
    </p>
  </fieldset>

  <fieldset>
    <legend class="ui-label mb-1">Presets</legend>
    <div class="flex flex-wrap gap-1">
      {#each PRESETS as preset (preset.label)}
        <Button
          class="!px-2 text-xs aria-pressed:!border-accent aria-pressed:text-accent"
          aria-pressed={form.matches(preset)}
          onclick={() => form.applyPreset(preset)}
        >
          {preset.label}
        </Button>
      {/each}
    </div>
  </fieldset>

  <div class="flex flex-wrap items-end gap-2">
    <Select
      label="Background"
      items={backgrounds}
      bind:value={() => form.background, (value) => (form.picked = value)}
    />
    {#if form.background === 'color'}
      <ColorField label="Background colour" bind:value={form.color} />
    {/if}
  </div>

  <div class="flex justify-end">
    <Button type="submit" variant="primary" loading={creating} disabled={!form.valid}>
      Create design
    </Button>
  </div>
</form>
