<script lang="ts">
  // Lines the selected items up, and spaces them out.

  import AlignBottom from '@lucide/svelte/icons/align-end-horizontal';
  import AlignRight from '@lucide/svelte/icons/align-end-vertical';
  import AlignMiddle from '@lucide/svelte/icons/align-center-horizontal';
  import AlignCenter from '@lucide/svelte/icons/align-center-vertical';
  import AlignTop from '@lucide/svelte/icons/align-start-horizontal';
  import AlignLeft from '@lucide/svelte/icons/align-start-vertical';
  import DistributeX from '@lucide/svelte/icons/align-horizontal-distribute-center';
  import DistributeY from '@lucide/svelte/icons/align-vertical-distribute-center';
  import { canTransform } from '#lib/doc/ops.ts';
  import IconButton from '#lib/ui/IconButton.svelte';
  import { commands, type Command, type CommandId } from '../commands.ts';
  import { getEditor } from '../store.svelte.ts';
  import type { SectionProps } from './sections.ts';

  let { items, shell }: SectionProps = $props();

  const store = getEditor();

  const aligns = [
    ['alignLeft', AlignLeft],
    ['alignCenter', AlignCenter],
    ['alignRight', AlignRight],
    ['alignTop', AlignTop],
    ['alignMiddle', AlignMiddle],
    ['alignBottom', AlignBottom]
  ] as const;
  const distributes = [
    ['distributeX', DistributeX],
    ['distributeY', DistributeY]
  ] as const;
  // Hidden items take no part.
  const visible = $derived(items.filter((item) => item.visible));
  /** Spacing out needs three. */
  const rows = $derived(visible.length > 2 ? [aligns, distributes] : [aligns]);
  const title = $derived(visible.length > 1 ? 'Align' : 'Align to the design');
  const locked = $derived(visible.length > 0 && !visible.some(canTransform));
</script>

<div role="group" aria-label={title} title={locked ? 'Locked. Unlock to align.' : undefined}>
  <h3 class="ui-label mb-1">{title}</h3>
  {#each rows as row, index (index)}
    <div class="flex flex-wrap gap-1">
      {#each row as [id, Icon] (id)}
        {const command: Command = $derived(commands[id as CommandId])}
        <IconButton
          label={command.label}
          disabled={!command.isEnabled(store)}
          onclick={() => command.run(store, shell)}
        >
          <Icon size={16} />
        </IconButton>
      {/each}
    </div>
  {/each}
</div>
