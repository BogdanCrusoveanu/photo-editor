<script lang="ts">
  import { goto } from '$app/navigation';
  import { resolve } from '$app/paths';
  import { page } from '$app/state';
  import { APP_NAME } from '#lib/app.ts';
  import { formErrors } from '#lib/form-errors.ts';
  import { safeNext } from '#lib/next.ts';
  import { session } from '#lib/session.svelte.ts';
  import Button from '#lib/ui/Button.svelte';
  import TextField from '#lib/ui/TextField.svelte';

  let email = $state('');
  let password = $state('');
  let errors = $state.raw<Record<string, string>>({});
  let failure = $state('');
  let sending = $state(false);

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    errors = {};
    failure = '';
    sending = true;
    try {
      await session.login(email, password);
      const next = safeNext(page.url.searchParams.get('next'));
      // `next` is a checked path, and can name a page that does not exist.
      // eslint-disable-next-line svelte/no-navigation-without-resolve
      await goto(next, { replace: true }).catch(() => goto(resolve('/(app)'), { replace: true }));
    } catch (error) {
      ({ fields: errors, form: failure } = formErrors(error));
    } finally {
      sending = false;
    }
  }
</script>

<svelte:head>
  <title>Sign in · {APP_NAME}</title>
</svelte:head>

<main class="mx-auto mt-16 w-[min(360px,calc(100vw-32px))] rounded-panel bg-panel p-6">
  <h1 class="text-xl font-semibold">Sign in</h1>
  <form class="mt-4 flex flex-col gap-3" novalidate onsubmit={submit}>
    {#if failure}<p class="text-danger" role="alert">{failure}</p>{/if}
    <TextField
      label="Email"
      type="email"
      autocomplete="username"
      required
      error={errors.email}
      bind:value={email}
    />
    <TextField
      label="Password"
      type="password"
      autocomplete="current-password"
      required
      error={errors.password}
      bind:value={password}
    />
    <Button type="submit" variant="primary" loading={sending}>Sign in</Button>
  </form>
  <p class="mt-4">
    No account? <a
      class="text-accent underline"
      href={resolve(`register?${page.url.searchParams}`)}
    >
      Create one
    </a>
  </p>
</main>
