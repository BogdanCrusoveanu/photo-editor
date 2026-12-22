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

  let displayName = $state('');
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
      await session.register(email, password, displayName);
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
  <title>Create account · {APP_NAME}</title>
</svelte:head>

<main class="mx-auto mt-16 w-[min(360px,calc(100vw-32px))] rounded-panel bg-panel p-6">
  <h1 class="text-xl font-semibold">Create account</h1>
  <form class="mt-4 flex flex-col gap-3" novalidate onsubmit={submit}>
    {#if failure}<p class="text-danger" role="alert">{failure}</p>{/if}
    <TextField
      label="Name"
      autocomplete="name"
      required
      error={errors.displayName}
      bind:value={displayName}
    />
    <TextField
      label="Email"
      type="email"
      autocomplete="email"
      required
      error={errors.email}
      bind:value={email}
    />
    <TextField
      label="Password"
      type="password"
      autocomplete="new-password"
      required
      hint="Use 10 to 128 characters."
      error={errors.password}
      bind:value={password}
    />
    <Button type="submit" variant="primary" loading={sending}>Create account</Button>
  </form>
  <p class="mt-4">
    Have an account? <a
      class="text-accent underline"
      href={resolve(`login?${page.url.searchParams}`)}
    >
      Sign in
    </a>
  </p>
</main>
