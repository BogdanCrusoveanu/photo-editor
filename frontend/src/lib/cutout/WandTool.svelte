<script lang="ts">
  // What a click with the wand does, and how much of the colour it takes.

  import Eraser from '@lucide/svelte/icons/eraser';
  import Paintbrush from '@lucide/svelte/icons/paintbrush';
  import { onMount } from 'svelte';
  import Button from '#lib/ui/Button.svelte';
  import Slider from '#lib/ui/Slider.svelte';
  import type { MagicWand } from './magicWand.svelte.ts';
  import { DEFAULT_TOLERANCE, type WandMode } from './wand.ts';

  type Props = {
    wand: MagicWand;
    /** What a click would do now: the other mode while Alt is held. */
    mode: WandMode;
    /** Whether the parts that were taken away are shown in red. */
    showRemoved: boolean;
  };

  let { wand, mode, showRemoved = $bindable() }: Props = $props();

  const MODES = [
    { id: 'remove', label: 'Remove', icon: Eraser },
    { id: 'restore', label: 'Restore', icon: Paintbrush }
  ] as const;

  onMount(() => wand.warmUp());
</script>

<div class="flex flex-col gap-3">
  <Button onclick={() => wand.removeBackground()}>Remove white background</Button>
  <p class="text-xs text-muted">
    Or any other plain colour, if all four corners have it. It is done in your browser.
  </p>
  <div class="flex gap-1" role="group" aria-label="Wand">
    {#each MODES as { id, label, icon: Icon } (id)}
      <Button
        class="flex-1 aria-pressed:!border-accent aria-pressed:shadow-[inset_0_0_0_1px_var(--accent)]"
        aria-pressed={mode === id}
        onclick={() => (wand.mode = id)}
      >
        <Icon size={16} aria-hidden="true" />
        {label}
      </Button>
    {/each}
  </div>
  <p class="text-xs text-muted">
    Click a colour in the picture. Hold Alt to switch between the two.
  </p>
  <Slider
    label="Tolerance"
    defaultValue={DEFAULT_TOLERANCE}
    value={wand.tolerance}
    onpreview={(tolerance) => void wand.setTolerance(tolerance)}
  />
  <label class="flex min-h-(--control-h) cursor-pointer items-center gap-2">
    <input type="checkbox" bind:checked={wand.contiguous} />
    Connected area only
  </label>
  <label class="flex min-h-(--control-h) cursor-pointer items-center gap-2">
    <input type="checkbox" bind:checked={showRemoved} />
    Show removed parts
  </label>
</div>
