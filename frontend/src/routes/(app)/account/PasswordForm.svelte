<script lang="ts">
  import { formErrors } from '#lib/form-errors.ts';
  import { session } from '#lib/session.svelte.ts';
  import Button from '#lib/ui/Button.svelte';
  import TextField from '#lib/ui/TextField.svelte';
  import { toasts } from '#lib/ui/toasts.svelte.ts';

  let { email }: { email: string } = $props();

  let current = $state('');
  let next = $state('');
  let errors = $state.raw<Record<string, string>>({});
  let failure = $state('');
  let sending = $state(false);

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    errors = {};
    failure = '';
    sending = true;
    try {
      await session.changePassword(current, next);
      current = '';
      next = '';
      toasts.show('Password changed. Other devices are signed out.');
    } catch (error) {
      ({ fields: errors, form: failure } = formErrors(error));
    } finally {
      sending = false;
    }
  }
</script>

<form class="flex flex-col gap-3" novalidate onsubmit={submit}>
  {#if failure}<p class="text-danger" role="alert">{failure}</p>{/if}
  <!-- Tells a password manager which account the new password belongs to. -->
  <input type="email" autocomplete="username" value={email} readonly hidden />
  <TextField
    label="Current password"
    type="password"
    autocomplete="current-password"
    required
    error={errors.currentPassword}
    bind:value={current}
  />
  <TextField
    label="New password"
    type="password"
    autocomplete="new-password"
    required
    hint="Use 10 to 128 characters."
    error={errors.newPassword}
    bind:value={next}
  />
  <Button type="submit" variant="primary" class="self-start" loading={sending}>
    Change password
  </Button>
</form>
