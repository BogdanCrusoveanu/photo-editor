<script lang="ts">
  import Toast from './Toast.svelte';
  import { toasts } from './toasts.svelte.ts';
</script>

<!-- Always present, so that screen readers notice new messages. -->
<div
  class="pointer-events-none fixed inset-x-0 bottom-4 z-60 mx-auto flex w-[min(420px,calc(100vw-32px))] flex-col gap-2"
  aria-live="polite"
>
  {#each toasts.list as toast (toast.id)}
    <Toast
      message={toast.message}
      action={toast.action}
      ondismiss={() => toasts.dismiss(toast.id)}
    />
  {/each}
</div>
