<script lang="ts">
  // Adds text to the middle of the view.

  import Button from '#lib/ui/Button.svelte';
  import { commands, type Shell } from '../commands.ts';
  import { getEditor } from '../store.svelte.ts';

  type Props = {
    shell: Shell;
    /** A text was added, and the canvas is wanted next. */
    onchosen: () => void;
  };

  let { shell, onchosen }: Props = $props();

  const store = getEditor();

  function add() {
    onchosen();
    commands.addText.run(store, shell);
  }
</script>

<div class="flex flex-col gap-2">
  <Button variant="primary" disabled={!commands.addText.isEnabled(store)} onclick={add}>
    {commands.addText.label}
  </Button>
  <p class="text-muted">
    {store.tool === 'text'
      ? 'Click on the design where the text should be.'
      : 'Press T to click on the design where the text should be.'}
  </p>
</div>
