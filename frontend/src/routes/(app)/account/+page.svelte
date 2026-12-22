<script lang="ts">
  import { APP_NAME } from '#lib/app.ts';
  import { formatBytes } from '#lib/bytes.ts';
  import ThemeSwitch from '#lib/ui/ThemeSwitch.svelte';
  import DeleteAccount from './DeleteAccount.svelte';
  import NameForm from './NameForm.svelte';
  import PasswordForm from './PasswordForm.svelte';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();

  // Over the quota is possible if the operator lowers it.
  const used = $derived(Math.min(100, (100 * data.me.storageUsed) / (data.me.storageQuota || 1)));
</script>

<svelte:head>
  <title>Account · {APP_NAME}</title>
</svelte:head>

<main class="mx-auto flex w-[min(480px,100%)] flex-col gap-4 p-4">
  <h1 class="text-xl font-semibold">Account</h1>

  <section class="rounded-panel bg-panel p-5" aria-labelledby="profile-heading">
    <h2 id="profile-heading" class="mb-3 text-lg font-semibold">Profile</h2>
    <NameForm name={data.me.displayName} email={data.me.email} />
  </section>

  <section class="rounded-panel bg-panel p-5" aria-labelledby="password-heading">
    <h2 id="password-heading" class="mb-3 text-lg font-semibold">Password</h2>
    <PasswordForm email={data.me.email} />
  </section>

  <section class="rounded-panel bg-panel p-5" aria-labelledby="theme-heading">
    <h2 id="theme-heading" class="mb-3 text-lg font-semibold">Appearance</h2>
    <ThemeSwitch />
  </section>

  <section class="rounded-panel bg-panel p-5" aria-labelledby="storage-heading">
    <h2 id="storage-heading" class="mb-3 text-lg font-semibold">Storage</h2>
    <p class="mb-2">
      {formatBytes(data.me.storageUsed)} of {formatBytes(data.me.storageQuota)} used
    </p>
    <div
      class="h-2 overflow-hidden rounded-full bg-border"
      role="progressbar"
      aria-labelledby="storage-heading"
      aria-valuemin={0}
      aria-valuemax={data.me.storageQuota}
      aria-valuenow={data.me.storageUsed}
    >
      <div class="h-full bg-accent" style:width="{used}%"></div>
    </div>
  </section>

  <section class="rounded-panel bg-panel p-5" aria-labelledby="delete-heading">
    <h2 id="delete-heading" class="mb-3 text-lg font-semibold">Delete account</h2>
    <p class="mb-3 text-muted">Removes your account, designs, photos and fonts for good.</p>
    <DeleteAccount />
  </section>
</main>
