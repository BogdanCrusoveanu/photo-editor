<script lang="ts">
  import Copy from '@lucide/svelte/icons/copy';
  import Ellipsis from '@lucide/svelte/icons/ellipsis';
  import FolderOpen from '@lucide/svelte/icons/folder-open';
  import Pencil from '@lucide/svelte/icons/pencil';
  import Trash from '@lucide/svelte/icons/trash-2';
  import { tick } from 'svelte';
  import { goto } from '$app/navigation';
  import { resolve } from '$app/paths';
  import type { DesignSummary } from '#lib/api/generated/DesignSummary.ts';
  import Menu, { type MenuItem } from '#lib/ui/Menu.svelte';
  import { ago } from './age.ts';
  import { failure } from './designs.svelte.ts';
  import { sentPictures } from './pictures.ts';
  import ShapeDrawing from './ShapeDrawing.svelte';

  type Props = {
    design: DesignSummary;
    now: number;
    onrename: (name: string) => Promise<void>;
    onduplicate: () => void;
    ondelete: () => void;
  };

  let { design, now, onrename, onduplicate, ondelete }: Props = $props();

  const href = $derived(resolve('/design/[id]', { id: design.id }));
  const sent = $derived(sentPictures.get(design.id) ?? 0);
  // `n` asks again for a picture that was replaced while its revision stayed.
  const picture = $derived(
    `/api/designs/${design.id}/thumbnail?v=${design.revision}${sent ? `&n=${sent}` : ''}`
  );
  /** The address of a picture that could not be loaded. */
  let broken = $state('');
  /** Whether a picture is on screen. It stays while a newer one is on its way. */
  let arrived = $state(false);
  const wanted = $derived((design.hasThumbnail || sent > 0) && broken !== picture);

  let renaming = $state(false);
  let name = $state('');
  let error = $state('');
  let saving = false;
  let input = $state<HTMLInputElement>();
  let link = $state<HTMLAnchorElement>();

  function startRename() {
    name = design.name;
    error = '';
    renaming = true;
  }

  /** `refocus` is false when the focus has already gone somewhere else. */
  async function stopRename(refocus: boolean) {
    renaming = false;
    if (!refocus) return;
    await tick();
    link?.focus();
  }

  async function save(refocus: boolean) {
    if (!renaming || saving) return;
    const next = name.trim();
    // Leaving the field with nothing to save gives the rename up.
    if (next === design.name || (!next && !refocus)) return stopRename(refocus);
    if (!next) {
      error = 'Enter a name.';
      return;
    }
    saving = true;
    error = '';
    try {
      await onrename(next);
      await stopRename(refocus && document.activeElement === input);
    } catch (cause) {
      error = failure(cause);
    } finally {
      saving = false;
    }
  }

  function keydown(event: KeyboardEvent) {
    // Enter and Escape can belong to an input method that is composing a character.
    if (event.isComposing) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      save(true);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      stopRename(true);
    }
  }

  // The menu gives the focus back to its button, which would take it from the name field.
  function focusName(event: Event) {
    if (!renaming) return;
    event.preventDefault();
    input?.select();
    input?.focus();
  }

  const items: MenuItem[] = [
    // eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved above
    { label: 'Open', icon: FolderOpen, onselect: () => goto(href) },
    { label: 'Rename', icon: Pencil, onselect: startRename },
    { label: 'Duplicate', icon: Copy, onselect: () => onduplicate() },
    'separator',
    { label: 'Delete', icon: Trash, danger: true, onselect: () => ondelete() }
  ];
</script>

<!-- The name's link covers the whole card. The field and the menu lie above it. -->
<article class="relative flex h-full flex-col rounded-panel border border-border bg-panel">
  <div class="ui-checkerboard aspect-square rounded-t-panel p-3">
    <div class="relative size-full">
      <!-- Gone once the picture is there, as it would show through a transparent one. -->
      {#if !wanted || !arrived}
        <ShapeDrawing shape={design.shape} width={design.width} height={design.height} />
      {/if}
      {#if wanted}
        <img
          class="absolute inset-0 size-full object-contain"
          src={picture}
          alt=""
          loading="lazy"
          onload={() => (arrived = true)}
          onerror={() => {
            broken = picture;
            arrived = false;
          }}
        />
      {/if}
    </div>
  </div>

  <div class="flex items-start gap-1 p-2">
    <div class="min-w-0 flex-1">
      {#if renaming}
        <input
          bind:this={input}
          class="ui-input relative z-10"
          aria-label="Design name"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `rename-${design.id}` : undefined}
          maxlength="120"
          bind:value={name}
          onkeydown={keydown}
          onblur={() => save(false)}
        />
        {#if error}
          <p id="rename-{design.id}" class="text-xs text-danger" role="alert">{error}</p>
        {/if}
      {:else}
        <!-- eslint-disable svelte/no-navigation-without-resolve -- resolved above -->
        <a
          bind:this={link}
          class="block truncate font-semibold after:absolute after:inset-0 after:rounded-panel"
          {href}
          title={design.name}
          data-design={design.id}
        >
          {design.name}
        </a>
        <!-- eslint-enable svelte/no-navigation-without-resolve -->
      {/if}
      <p class="text-xs text-muted">{design.width} × {design.height} px</p>
      <p class="text-xs text-muted">changed {ago(design.updatedAt, now)}</p>
    </div>
    <div class="relative z-10">
      <Menu label="Actions for {design.name}" {items} oncloseautofocus={focusName}>
        {#snippet icon()}<Ellipsis size={16} />{/snippet}
      </Menu>
    </div>
  </div>
</article>
