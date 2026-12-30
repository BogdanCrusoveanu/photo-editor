<script lang="ts">
  import Button from '#lib/ui/Button.svelte';
  import Select from '#lib/ui/Select.svelte';
  import BoxFields from './BoxFields.svelte';
  import { centred, CROP_RATIOS, cropRatio, type CropRatio } from './boxes.ts';
  import type { CutoutSession } from './session.svelte.ts';

  type Props = {
    session: CutoutSession;
    /** The proportions that the crop keeps. */
    choice: CropRatio;
  };

  let { session, choice = $bindable() }: Props = $props();

  const full = $derived({ x: 0, y: 0, w: session.source.width, h: session.source.height });
  const ratio = $derived(cropRatio(choice, session.source));

  function choose(value: CropRatio) {
    const next = cropRatio(value, session.source);
    if (next !== null) session.change({ crop: centred(full, next) });
  }

  function whole() {
    choice = 'free';
    session.change({ crop: full });
  }
</script>

<div class="flex flex-col gap-3">
  <Select label="Proportions" items={[...CROP_RATIOS]} bind:value={choice} onchange={choose} />
  <BoxFields
    box={session.values.crop}
    bounds={full}
    {ratio}
    onpreview={(crop) => session.preview({ crop })}
    oncommit={() => session.commit()}
    oncancel={() => session.cancel()}
  />
  <Button onclick={whole}>Show the whole photo</Button>
</div>
