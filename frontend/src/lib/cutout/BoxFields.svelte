<script lang="ts">
  // A box as four numbers, for those who do not drag.

  import NumberField from '#lib/ui/NumberField.svelte';
  import { inside, type Box } from './boxes.ts';

  type Props = {
    box: Box;
    bounds: Box;
    /** Width per height that the box keeps, or `null` for any. */
    ratio: number | null;
    onpreview: (box: Box) => void;
    oncommit: () => void;
    oncancel: () => void;
  };

  let { box, bounds, ratio, onpreview, oncommit, oncancel }: Props = $props();

  function set(side: keyof Box, value: number) {
    const next = { ...box, [side]: value };
    if (ratio !== null && side === 'w') next.h = value / ratio;
    if (ratio !== null && side === 'h') next.w = value * ratio;
    onpreview(inside(next, bounds, ratio));
  }

  const fields = $derived([
    { key: 'x', label: 'Left', min: 0, max: bounds.w - 1 },
    { key: 'y', label: 'Top', min: 0, max: bounds.h - 1 },
    { key: 'w', label: 'Width', min: 1, max: bounds.w },
    { key: 'h', label: 'Height', min: 1, max: bounds.h }
  ] as const);
</script>

<div class="grid grid-cols-2 gap-2">
  {#each fields as { key, label, min, max } (key)}
    <NumberField
      {label}
      unit="px"
      {min}
      {max}
      precision={0}
      value={box[key]}
      onpreview={(value) => set(key, value)}
      {oncommit}
      {oncancel}
    />
  {/each}
</div>
