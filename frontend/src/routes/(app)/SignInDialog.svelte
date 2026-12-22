<script lang="ts">
  import { onDestroy } from 'svelte';
  import { onSignInNeeded } from '#lib/api/client.ts';
  import { formErrors } from '#lib/form-errors.ts';
  import { session } from '#lib/session.svelte.ts';
  import Button from '#lib/ui/Button.svelte';
  import Dialog from '#lib/ui/Dialog.svelte';
  import TextField from '#lib/ui/TextField.svelte';

  /** Answers the call that is waiting. Set while the dialog is open. */
  let answer = $state.raw<((signedIn: boolean) => void) | null>(null);
  let password = $state('');
  let errors = $state.raw<Record<string, string>>({});
  let failure = $state('');
  let sending = $state(false);

  // Registered at once, not on mount: the page below may make its first call before that.
  onDestroy(
    onSignInNeeded(() => {
      password = '';
      errors = {};
      failure = '';
      return new Promise((resolve) => (answer = resolve));
    })
  );

  function close(signedIn: boolean) {
    answer?.(signedIn);
    answer = null;
  }

  // The same account only: the page holds that user's work.
  const email = $derived(session.user?.email ?? '');

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    errors = {};
    failure = '';
    sending = true;
    try {
      await session.login(email, password);
      close(true);
    } catch (error) {
      ({ fields: errors, form: failure } = formErrors(error));
    } finally {
      sending = false;
    }
  }
</script>

<Dialog
  bind:open={() => answer !== null, (open) => !open && close(false)}
  title="Sign in again"
  description="Your session ended. Sign in to carry on where you were."
>
  <form class="flex flex-col gap-3" novalidate onsubmit={submit}>
    {#if failure}<p class="text-danger" role="alert">{failure}</p>{/if}
    <TextField label="Email" type="email" autocomplete="username" readonly value={email} />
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
</Dialog>
