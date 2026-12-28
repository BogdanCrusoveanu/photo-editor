<script lang="ts">
  // The shapes as buttons, for a photo's frame and for the design.

  import ShapeDrawing from '#lib/dashboard/ShapeDrawing.svelte';
  import { SHAPES, type ShapeChoice, type ShapeId } from '#lib/doc/presets.ts';
  import Button from '#lib/ui/Button.svelte';

  type Props = {
    /** The shape that is there now. */
    value: ShapeId | undefined;
    disabled?: (choice: ShapeChoice) => boolean;
    onchoose: (choice: ShapeChoice) => void;
  };

  let { value, disabled, onchoose }: Props = $props();
</script>

<!-- As wide as their names need: three equal columns are too narrow for the longest one. -->
<div class="grid grid-cols-[repeat(3,auto)] gap-1">
  {#each SHAPES as choice (choice.id)}
    <Button
      class="!justify-start !gap-1 !px-1 text-xs aria-pressed:!border-accent aria-pressed:shadow-[inset_0_0_0_1px_var(--accent)]"
      aria-pressed={value === choice.id}
      disabled={disabled?.(choice)}
      onclick={() => onchoose(choice)}
    >
      <span class="size-4 shrink-0">
        <ShapeDrawing shape={choice.shape} width={choice.oneSide ? 12 : 16} height={12} />
      </span>
      {choice.label}
    </Button>
  {/each}
</div>
