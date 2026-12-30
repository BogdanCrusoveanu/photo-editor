<script lang="ts">
  import Button from '#lib/ui/Button.svelte';
  import NumberField from '#lib/ui/NumberField.svelte';
  import { lockedSize, MAX_OUTPUT_SIDE, type CutoutSession } from './session.svelte.ts';

  let { session }: { session: CutoutSession } = $props();

  const output = $derived(session.values.output);
  /** The size of what is cut out, which the picture has unless another one is set. */
  const region = $derived(session.regionSize());
  const width = $derived(output.width ?? region?.width ?? 0);
  const height = $derived(output.height ?? region?.height ?? 0);

  function set(side: 'width' | 'height', value: number) {
    if (!region) return;
    const size = output.ratioLocked
      ? lockedSize(region, side, value)
      : { width, height, [side]: value };
    session.preview({ output: { ...size, ratioLocked: output.ratioLocked } });
  }

  function lock(ratioLocked: boolean) {
    // Back in proportion, from the width.
    const size =
      ratioLocked && output.width !== null && region && lockedSize(region, 'width', width);
    session.change({ output: { ...output, ...size, ratioLocked } });
  }
</script>

<div class="flex flex-col gap-3">
  <div class="grid grid-cols-2 gap-2">
    {#each [{ side: 'width', label: 'Width', value: width }, { side: 'height', label: 'Height', value: height }] as const as field (field.side)}
      <NumberField
        label={field.label}
        unit="px"
        min={1}
        max={MAX_OUTPUT_SIDE}
        precision={0}
        disabled={!region}
        value={field.value}
        onpreview={(value) => set(field.side, value)}
        oncommit={() => session.commit()}
        oncancel={() => session.cancel()}
      />
    {/each}
  </div>
  <label class="flex min-h-(--control-h) cursor-pointer items-center gap-2">
    <input
      type="checkbox"
      checked={output.ratioLocked}
      onchange={(e) => lock(e.currentTarget.checked)}
    />
    Keep proportions
  </label>
  <Button
    disabled={output.width === null}
    onclick={() => session.change({ output: { ...output, width: null, height: null } })}
  >
    Original size
  </Button>
</div>
