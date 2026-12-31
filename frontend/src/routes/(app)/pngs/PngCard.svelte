<script lang="ts">
  import Download from '@lucide/svelte/icons/download';
  import Ellipsis from '@lucide/svelte/icons/ellipsis';
  import Pencil from '@lucide/svelte/icons/pencil';
  import Brush from '@lucide/svelte/icons/brush';
  import Trash from '@lucide/svelte/icons/trash-2';
  import { tick } from 'svelte';
  import { goto } from '$app/navigation';
  import { resolve } from '$app/paths';
  import type { Asset } from '#lib/api/generated/Asset.ts';
  import { thumbnailUrl } from '#lib/library/photos.svelte.ts';
  import RenameField from '#lib/library/RenameField.svelte';
  import Button from '#lib/ui/Button.svelte';
  import Menu, { type MenuItem } from '#lib/ui/Menu.svelte';

  type Props = {
    png: Asset;
    isGoing: boolean;
    onuse: () => void;
    ondownload: () => void;
    onrename: (name: string) => Promise<void>;
    ondelete: () => void;
  };

  let { png, isGoing, onuse, ondownload, onrename, ondelete }: Props = $props();

  const day = new Intl.DateTimeFormat('en', { dateStyle: 'medium' });

  let renaming = $state(false);
  let field = $state<ReturnType<typeof RenameField>>();
  let root = $state<HTMLElement>();

  async function closeRename(refocus: boolean) {
    renaming = false;
    if (!refocus) return;
    await tick();
    root?.querySelector<HTMLElement>('[data-png]')?.focus();
  }

  // The menu gives the focus back to its button, which would take it from the name field.
  function focusName(event: Event) {
    if (!renaming) return;
    event.preventDefault();
    // The field can still be on its way.
    void tick().then(() => field?.focus());
  }

  const items: MenuItem[] = $derived([
    { label: 'Download', icon: Download, onselect: ondownload },
    { label: 'Rename', icon: Pencil, onselect: () => (renaming = true) },
    {
      label: 'Edit',
      icon: Brush,
      onselect: () => {
        const query = new URLSearchParams({ from: png.id });
        // eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved, with a query
        void goto(`${resolve('png')}?${query}`);
      }
    },
    'separator',
    { label: 'Delete', icon: Trash, danger: true, onselect: ondelete }
  ]);
</script>

<article
  bind:this={root}
  class={[
    'flex h-full flex-col rounded-panel border border-border bg-panel',
    isGoing && 'opacity-50'
  ]}
>
  <div class="ui-checkerboard aspect-square rounded-t-panel p-3">
    <img class="size-full object-contain" src={thumbnailUrl(png.id)} alt="" loading="lazy" />
  </div>
  <div class="flex flex-1 flex-col gap-2 p-2">
    <div>
      {#if renaming}
        <RenameField
          bind:this={field}
          name={png.name}
          label="PNG name"
          {onrename}
          onclose={closeRename}
        />
      {:else}
        <h2 class="truncate font-semibold" title={png.name}>{png.name}</h2>
      {/if}
      <p class="text-xs text-muted tabular-nums">{png.width} × {png.height} px</p>
      <p class="text-xs text-muted">{day.format(png.createdAt)}</p>
    </div>
    <div class="mt-auto flex gap-1">
      <Button
        class="min-w-0 flex-1 !px-1 text-xs"
        aria-label="Use {png.name} in a design"
        disabled={isGoing}
        onclick={onuse}
        data-png={png.id}
      >
        Use in a design
      </Button>
      <Menu label="Actions for {png.name}" {items} disabled={isGoing} oncloseautofocus={focusName}>
        {#snippet icon()}<Ellipsis size={16} />{/snippet}
      </Menu>
    </div>
  </div>
</article>
