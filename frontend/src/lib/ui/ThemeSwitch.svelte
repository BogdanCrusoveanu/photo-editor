<script lang="ts">
  import Select from './Select.svelte';
  import { theme, type Theme } from './theme.svelte.ts';

  const items: { value: Theme; label: string }[] = [
    { value: 'system', label: 'System' },
    { value: 'light', label: 'Light' },
    { value: 'dark', label: 'Dark' }
  ];
</script>

<Select label="Theme" {items} bind:value={() => theme.value, (next) => (theme.value = next)} />
