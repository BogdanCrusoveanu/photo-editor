<script lang="ts">
  import { goto } from '$app/navigation';
  import { resolve } from '$app/paths';
  import { formErrors } from '#lib/form-errors.ts';
  import { session } from '#lib/session.svelte.ts';
  import Button from '#lib/ui/Button.svelte';
  import Dialog from '#lib/ui/Dialog.svelte';
  import TextField from '#lib/ui/TextField.svelte';
  import { toasts } from '#lib/ui/toasts.svelte.ts';

  let open = $state(false);
  let password = $state('');
  let errors = $state.raw<Record<string, string>>({});
  let failure = $state('');
  let sending = $state(false);

  function ask() {
    password = '';
    errors = {};
    failure = '';
    open = true;
  }

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    errors = {};
    failure = '';
    sending = true;
    try {
      await session.deleteAccount(password);
      toasts.show('Account deleted');
      await goto(resolve('login'), { replace: true });
    } catch (error) {
      ({ fields: errors, form: failure } = formErrors(error));
    } finally {
      sending = false;
    }
  }
</script>

<Button variant="danger" onclick={ask}>Delete account</Button>

<Dialog
  bind:open
  title="Delete your account?"
  description="Your designs, photos and fonts are removed for good. This cannot be undone."
>
  <form class="flex flex-col gap-3" novalidate onsubmit={submit}>
    {#if failure}<p class="text-danger" role="alert">{failure}</p>{/if}
    <TextField
      label="Password"
      type="password"
      autocomplete="current-password"
      required
      error={errors.password}
      bind:value={password}
    />
    <div class="flex justify-end gap-2">
      <Button onclick={() => (open = false)}>Cancel</Button>
      <Button type="submit" variant="danger" loading={sending}>Delete account</Button>
    </div>
  </form>
</Dialog>
