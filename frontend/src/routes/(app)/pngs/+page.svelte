<script lang="ts">
  import { onMount, tick, untrack } from 'svelte';
  import { afterNavigate, goto } from '$app/navigation';
  import { resolve } from '$app/paths';
  import { navigating, page } from '$app/state';
  import { getImage } from '#lib/api/client.ts';
  import type { Asset } from '#lib/api/generated/Asset.ts';
  import { APP_NAME } from '#lib/app.ts';
  import { failure } from '#lib/dashboard/designs.svelte.ts';
  import { fileName } from '#lib/editor/export/fileName.ts';
  import { download } from '#lib/editor/export/save.ts';
  import { assetUrl } from '#lib/editor/render/imageCache.ts';
  import { loadNear } from '#lib/library/near.ts';
  import NothingFound from '#lib/library/NothingFound.svelte';
  import { notDeleted, PhotoLibrary } from '#lib/library/photos.svelte.ts';
  import SearchField from '#lib/library/SearchField.svelte';
  import Button from '#lib/ui/Button.svelte';
  import ConfirmDialog from '#lib/ui/ConfirmDialog.svelte';
  import EmptyState from '#lib/ui/EmptyState.svelte';
  import Spinner from '#lib/ui/Spinner.svelte';
  import { toasts } from '#lib/ui/toasts.svelte.ts';
  import PngCard from './PngCard.svelte';
  import UseDialog from './UseDialog.svelte';

  const inAddress = () => page.url.searchParams.get('q') ?? '';

  const library = new PhotoLibrary('cutout', inAddress());
  let field = $state<ReturnType<typeof SearchField>>();
  let root = $state<HTMLElement>();
  let doomed = $state.raw<Asset | null>(null);
  let confirming = $state(false);
  let used = $state.raw<Asset | null>(null);
  let using = $state(false);

  const none = $derived(library.loaded && library.items.length === 0 && library.cursor === null);
  const empty = $derived(none && !library.shown.q && !library.q.trim());

  onMount(() => {
    library.load();
    field?.focus();
    return library.listen();
  });

  // Back, forward and the link in the bar change the address, and `goto` below follows the field.
  afterNavigate(({ type }) => {
    if (type !== 'goto' && inAddress() !== library.asked) void library.searchNow(inAddress());
  });

  $effect(() => {
    const q = library.asked;
    untrack(() => {
      // On the way to another page, this would lead back.
      if (q === inAddress() || navigating.to) return;
      const query = q ? `?${new URLSearchParams({ q })}` : '';
      // eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved, with a query
      void goto(`${resolve('pngs')}${query}`, { replace: true, reset: false });
    });
  });

  $effect(() => {
    if (!empty) return;
    // The search field is gone, and the focus with it.
    if (document.activeElement === document.body) focusCreate();
  });

  const focusCreate = () => root?.querySelector<HTMLElement>('[data-create]')?.focus();

  async function save(png: Asset) {
    try {
      download(await getImage(assetUrl(png.id)), `${fileName(png.name, 'PNG')}.png`);
      toasts.show('PNG downloaded');
    } catch (error) {
      toasts.show(failure(error));
    }
  }

  async function remove() {
    if (!doomed) return;
    const png = doomed;
    const index = library.items.findIndex(({ id }) => id === png.id);
    try {
      await library.remove(png.id);
    } catch (error) {
      toasts.show(notDeleted(png, error));
      return;
    }
    toasts.show('PNG deleted');
    await tick();
    // The one that had the focus is gone: go to the one that took its place.
    const next = library.items[index] ?? library.items[index - 1];
    const button = next && root?.querySelector<HTMLElement>(`[data-png="${next.id}"]`);
    if (button) button.focus();
    else if (field) field.focus();
    else focusCreate();
  }
</script>

<svelte:head>
  <title>My PNGs · {APP_NAME}</title>
</svelte:head>

<main class="mx-auto flex max-w-6xl flex-col gap-4 p-4" bind:this={root}>
  <h1 class="text-xl font-semibold">My PNGs</h1>

  {#if empty}
    <EmptyState title="PNGs that you save in the PNG creator show up here.">
      <a class="ui-button ui-button-primary" href={resolve('png')} data-create>Create a PNG</a>
    </EmptyState>
  {:else}
    <div class="max-w-md"><SearchField bind:this={field} {library} label="Search PNGs" /></div>
    {#if none}
      <NothingFound {library} oncleared={() => field?.focus()} />
    {:else}
      <ul
        class={[
          'grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-3',
          library.stale && 'opacity-50'
        ]}
        aria-label="My PNGs"
        aria-busy={library.stale}
      >
        {#each library.items as png (png.id)}
          <li class="min-w-0">
            <PngCard
              {png}
              isGoing={library.isGoing(png.id)}
              onuse={() => {
                used = png;
                using = true;
              }}
              ondownload={() => save(png)}
              onrename={(name) => library.rename(png.id, name)}
              ondelete={() => {
                doomed = png;
                confirming = true;
              }}
            />
          </li>
        {/each}
      </ul>
    {/if}

    {#if !library.loaded || library.cursor !== null}
      <div
        class="flex flex-col items-center gap-2"
        {@attach library.loaded && loadNear(library, '400px')}
      >
        {#if library.error}
          <p class="text-danger" role="alert">{library.error}</p>
          <Button onclick={() => library.load()}>Try again</Button>
        {:else}
          <Spinner label="Loading PNGs" />
        {/if}
      </div>
    {/if}
  {/if}
</main>

<UseDialog bind:open={using} png={used} />

<ConfirmDialog
  bind:open={confirming}
  title="Delete PNG?"
  message="“{doomed?.name}” will be deleted for good. This cannot be undone."
  confirmLabel="Delete PNG"
  onconfirm={remove}
/>
