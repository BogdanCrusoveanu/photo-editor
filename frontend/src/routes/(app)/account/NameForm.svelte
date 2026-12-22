<script lang="ts">
  import { formErrors } from '#lib/form-errors.ts';
  import { session } from '#lib/session.svelte.ts';
  import Button from '#lib/ui/Button.svelte';
  import TextField from '#lib/ui/TextField.svelte';
  import { toasts } from '#lib/ui/toasts.svelte.ts';

  let { name, email }: { name: string; email: string } = $props();

  // Follows `name`, and holds what is typed until then.
  let displayName = $derived(name);
  let errors = $state.raw<Record<string, string>>({});
  let failure = $state('');
  let sending = $state(false);

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    errors = {};
    failure = '';
    sending = true;
    try {
      await session.rename(displayName);
      // The server trims the name.
      displayName = session.user?.displayName ?? displayName;
      toasts.show('Name saved');
    } catch (error) {
      ({ fields: errors, form: failure } = formErrors(error));
    } finally {
      sending = false;
    }
  }
</script>

<form class="flex flex-col gap-3" novalidate onsubmit={submit}>
  {#if failure}<p class="text-danger" role="alert">{failure}</p>{/if}
  <TextField label="Email" type="email" readonly value={email} />
  <TextField
    label="Name"
    autocomplete="name"
    required
    error={errors.displayName}
    bind:value={displayName}
  />
  <Button type="submit" variant="primary" class="self-start" loading={sending}>Save name</Button>
</form>
