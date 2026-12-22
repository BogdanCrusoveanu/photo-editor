<script lang="ts">
  import { AlertDialog } from 'bits-ui';

  type Props = {
    open: boolean;
    title: string;
    message: string;
    /** Says the action, such as "Delete design". */
    confirmLabel: string;
    danger?: boolean;
    onconfirm: () => void;
  };

  let {
    open = $bindable(),
    title,
    message,
    confirmLabel,
    danger = true,
    onconfirm
  }: Props = $props();
</script>

<AlertDialog.Root bind:open>
  <AlertDialog.Portal>
    <AlertDialog.Overlay class="ui-overlay" />
    <AlertDialog.Content class="ui-dialog">
      <AlertDialog.Title class="text-xl font-semibold">{title}</AlertDialog.Title>
      <AlertDialog.Description class="mt-2 text-muted">{message}</AlertDialog.Description>
      <div class="mt-5 flex justify-end gap-2">
        <AlertDialog.Cancel class="ui-button">Cancel</AlertDialog.Cancel>
        <AlertDialog.Action
          class={['ui-button', danger ? 'ui-button-danger' : 'ui-button-primary']}
          onclick={() => {
            open = false;
            onconfirm();
          }}
        >
          {confirmLabel}
        </AlertDialog.Action>
      </div>
    </AlertDialog.Content>
  </AlertDialog.Portal>
</AlertDialog.Root>
