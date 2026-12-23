<script lang="ts">
  import { page } from '$app/state';
  import SignInDialog from '../../(app)/SignInDialog.svelte';
  import Opening from './Opening.svelte';
</script>

<!-- One editor for each design: nothing is carried over to another one. -->
{#key page.params.id}
  <Opening id={page.params.id!} />
{/key}
<SignInDialog />
