<script lang="ts">
  // What the brush does, and how large and how soft it is.

  import Eraser from '@lucide/svelte/icons/eraser';
  import Paintbrush from '@lucide/svelte/icons/paintbrush';
  import Button from '#lib/ui/Button.svelte';
  import Slider from '#lib/ui/Slider.svelte';
  import { MAX_BRUSH, MIN_BRUSH, type Brush, type BrushMode } from './brush.ts';

  type Props = {
    brush: Brush;
    /** What a stroke would do now: the other mode while Alt is held. */
    mode: BrushMode;
    /** Whether the parts that were taken away are shown in red. */
    showRemoved: boolean;
  };

  let { brush = $bindable(), mode, showRemoved = $bindable() }: Props = $props();

  const MODES = [
    { id: 'erase', label: 'Erase', icon: Eraser, key: 'b' },
    { id: 'restore', label: 'Restore', icon: Paintbrush, key: 'r' }
  ] as const;
</script>

<div class="flex flex-col gap-3">
  <div class="flex gap-1" role="group" aria-label="Brush">
    {#each MODES as { id, label, icon: Icon, key } (id)}
      <Button
        class="flex-1 aria-pressed:!border-accent aria-pressed:shadow-[inset_0_0_0_1px_var(--accent)]"
        aria-pressed={mode === id}
        aria-keyshortcuts={key}
        onclick={() => (brush = { ...brush, mode: id })}
      >
        <Icon size={16} aria-hidden="true" />
        {label}
      </Button>
    {/each}
  </div>
  <p class="text-xs text-muted">
    Paint over the picture. Hold Alt to switch between the two. Two fingers zoom and move.
  </p>
  <Slider
    label="Brush size"
    min={MIN_BRUSH}
    max={MAX_BRUSH}
    format={(value) => `${value} px`}
    value={brush.size}
    onpreview={(size) => (brush = { ...brush, size })}
  />
  <Slider
    label="Hardness"
    defaultValue={100}
    format={(value) => `${value}%`}
    value={brush.hardness}
    onpreview={(hardness) => (brush = { ...brush, hardness })}
  />
  <label class="flex min-h-(--control-h) cursor-pointer items-center gap-2">
    <input type="checkbox" bind:checked={showRemoved} />
    Show removed parts
  </label>
</div>
