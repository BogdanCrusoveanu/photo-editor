<script lang="ts">
  import type { Snippet } from 'svelte';
  import { goto } from '$app/navigation';
  import { resolve } from '$app/paths';
  import { page } from '$app/state';
  import { ApiError } from '#lib/api/client.ts';
  import { session } from '#lib/session.svelte.ts';
  import Menu, { type MenuItem } from '#lib/ui/Menu.svelte';
  import { toasts } from '#lib/ui/toasts.svelte.ts';
  import SignInDialog from './SignInDialog.svelte';

  let { children }: { children: Snippet } = $props();

  const links = [
    { href: resolve('/(app)'), label: 'Designs' },
    { href: resolve('png'), label: 'PNG creator' },
    { href: resolve('pngs'), label: 'My PNGs' }
  ];

  async function signOut() {
    try {
      await session.logout();
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      toasts.show(error.message);
      return;
    }
    await goto(resolve('login'));
  }

  const account: MenuItem[] = [
    { label: 'Account', onselect: () => goto(resolve('account')) },
    { label: 'Sign out', onselect: signOut }
  ];
</script>

<header
  class="flex h-(--header-h) items-center gap-3 border-b border-border bg-panel px-4 sm:gap-4"
>
  <nav class="flex shrink-0 gap-3 whitespace-nowrap sm:gap-4" aria-label="Main">
    {#each links as link (link.href)}
      <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved above -->
      <a
        class="aria-[current=page]:font-semibold aria-[current=page]:text-accent"
        href={link.href}
        aria-current={page.url.pathname === link.href ? 'page' : undefined}
      >
        {link.label}
      </a>
    {/each}
  </nav>
  <div class="ml-auto min-w-0">
    <Menu class="max-w-full" label={session.user?.displayName ?? 'Account'} items={account} />
  </div>
</header>

{@render children()}
<SignInDialog />
