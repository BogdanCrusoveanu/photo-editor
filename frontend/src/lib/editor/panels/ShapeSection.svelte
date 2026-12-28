<script lang="ts">
  // The shape of the selected shape item.

  import { canEdit } from '#lib/doc/ops.ts';
  import type { ShapeItem } from '#lib/doc/types.ts';
  import Button from '#lib/ui/Button.svelte';
  import { commands } from '../commands.ts';
  import { getEditor } from '../store.svelte.ts';
  import type { SectionProps } from './sections.ts';
  import ShapeSettings from './ShapeSettings.svelte';

  let { items }: SectionProps = $props();

  const store = getEditor();

  const item = $derived(items[0] as ShapeItem);
</script>

<div
  class="flex flex-col items-start gap-2"
  title={canEdit(item) ? undefined : 'Locked. Unlock to change it.'}
>
  <ShapeSettings {item} />
  <Button
    disabled={!commands.useAsFrame.isEnabled(store)}
    onclick={() => commands.useAsFrame.run(store)}
  >
    {commands.useAsFrame.label}
  </Button>
</div>
