<script lang="ts">
  import { AlertDialog } from 'bits-ui';

  type Props = { open: boolean; onsave: () => void; onleave: () => void };
  let { open = $bindable(), onsave, onleave }: Props = $props();

  let saving = false;
</script>

<AlertDialog.Root bind:open>
  <AlertDialog.Portal>
    <AlertDialog.Overlay class="ui-overlay" />
    <AlertDialog.Content
      class="ui-dialog"
      onCloseAutoFocus={(event) => {
        if (!saving) return;
        saving = false;
        // Without a name, saving puts the focus there.
        event.preventDefault();
        onsave();
      }}
    >
      <AlertDialog.Title class="text-xl font-semibold">Save this PNG?</AlertDialog.Title>
      <AlertDialog.Description class="mt-2 text-muted">
        It is not in My PNGs yet, and leaving loses your last changes.
      </AlertDialog.Description>
      <div class="mt-5 flex flex-wrap justify-end gap-2">
        <AlertDialog.Cancel class="ui-button">Stay</AlertDialog.Cancel>
        <AlertDialog.Action
          class="ui-button"
          onclick={() => {
            open = false;
            onleave();
          }}
        >
          Leave without saving
        </AlertDialog.Action>
        <AlertDialog.Action
          class="ui-button ui-button-primary"
          onclick={() => {
            saving = true;
            open = false;
          }}
        >
          Save
        </AlertDialog.Action>
      </div>
    </AlertDialog.Content>
  </AlertDialog.Portal>
</AlertDialog.Root>
