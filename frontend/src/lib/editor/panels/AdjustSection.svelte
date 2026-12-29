<script lang="ts">
  // Brightness, contrast, saturation and warmth of the selected photos, ready-made sets of them, and
  // copying the look of one photo to others. The original files never change.

  import { canEdit } from '#lib/doc/ops.ts';
  import { PRESETS, setAdjust, type Adjust } from '#lib/doc/look.ts';
  import type { PhotoItem } from '#lib/doc/types.ts';
  import Button from '#lib/ui/Button.svelte';
  import Slider from '#lib/ui/Slider.svelte';
  import { commands, type Command, type CommandId } from '../commands.ts';
  import { sliding } from '../sliding.ts';
  import { getEditor } from '../store.svelte.ts';
  import { shared } from './properties.ts';
  import type { SectionProps } from './sections.ts';

  let { items, shell }: SectionProps = $props();

  const store = getEditor();
  // The panel makes this section anew for another selection, so these are its items for good.
  const ids = store.selection;

  const editable = $derived(items.some(canEdit));
  const shown = $derived((editable ? items.filter(canEdit) : items) as PhotoItem[]);

  const sliders = (
    [
      ['brightness', 'Brightness'],
      ['contrast', 'Contrast'],
      ['saturation', 'Saturation'],
      ['warmth', 'Warmth']
    ] as const
  ).map(([key, label]) => ({
    key,
    label,
    events: sliding(store, `Change ${key}`, (doc, value) => setAdjust(doc, ids, { [key]: value }))
  }));

  const isOn = (adjust: Adjust) =>
    shown.every((item) =>
      sliders.every(({ key }) => item.adjust[key] === adjust[key as keyof Adjust])
    );
</script>

{#snippet button(id: CommandId)}
  {const command: Command = $derived(commands[id])}
  <Button
    class="!px-2 text-xs"
    disabled={!command.isEnabled(store)}
    onclick={() => command.run(store, shell)}
  >
    {command.label}
  </Button>
{/snippet}

<div
  role="group"
  aria-label="Adjustments"
  class="flex flex-col gap-2"
  title={editable ? undefined : 'Locked. Unlock to change it.'}
>
  <h3 class="ui-label">Adjustments</h3>
  <div class="flex flex-wrap gap-1">
    {#each PRESETS as { label, adjust } (label)}
      <Button
        class="!px-2 text-xs aria-pressed:!border-accent aria-pressed:text-accent"
        aria-pressed={isOn(adjust)}
        disabled={!editable}
        onclick={() => store.change(label, (doc) => setAdjust(doc, ids, adjust))}
      >
        {label}
      </Button>
    {/each}
  </div>
  {#each sliders as { key, label, events } (key)}
    {const value = $derived(shared(shown.map((item) => item.adjust[key])))}
    <Slider
      {label}
      value={Number.isNaN(value) ? shown[0]!.adjust[key] : value}
      min={-100}
      max={100}
      defaultValue={0}
      mixed={Number.isNaN(value)}
      format={(n) => (Number.isNaN(value) ? 'Mixed' : String(n))}
      disabled={!editable}
      {...events}
    />
  {/each}
  <div class="flex flex-wrap gap-1">
    {@render button('copyLook')}
    {@render button('pasteLook')}
  </div>
</div>
