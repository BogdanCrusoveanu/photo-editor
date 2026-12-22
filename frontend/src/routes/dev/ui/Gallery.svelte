<script lang="ts">
  import Copy from '@lucide/svelte/icons/copy';
  import Ellipsis from '@lucide/svelte/icons/ellipsis';
  import Image from '@lucide/svelte/icons/image';
  import Lock from '@lucide/svelte/icons/lock';
  import Trash from '@lucide/svelte/icons/trash-2';
  import Button from '#lib/ui/Button.svelte';
  import ColorField from '#lib/ui/ColorField.svelte';
  import ConfirmDialog from '#lib/ui/ConfirmDialog.svelte';
  import Dialog from '#lib/ui/Dialog.svelte';
  import EmptyState from '#lib/ui/EmptyState.svelte';
  import IconButton from '#lib/ui/IconButton.svelte';
  import Menu, { type MenuItem } from '#lib/ui/Menu.svelte';
  import NumberField from '#lib/ui/NumberField.svelte';
  import Select from '#lib/ui/Select.svelte';
  import Slider from '#lib/ui/Slider.svelte';
  import Spinner from '#lib/ui/Spinner.svelte';
  import Tabs from '#lib/ui/Tabs.svelte';
  import ThemeSwitch from '#lib/ui/ThemeSwitch.svelte';
  import { toasts } from '#lib/ui/toasts.svelte.ts';
  import Tooltip from '#lib/ui/Tooltip.svelte';

  const variants = ['primary', 'secondary', 'danger', 'ghost'] as const;

  let events = $state.raw<string[]>([]);
  const log = (text: string) => (events = [text, ...events].slice(0, 8));

  /** Callbacks that write every event to the list. */
  const logged = (name: string) => ({
    onpreview: (value: unknown) => log(`${name}: preview ${value}`),
    oncommit: (value: unknown) => log(`${name}: commit ${value}`),
    oncancel: () => log(`${name}: cancel`)
  });

  let width = $state(1080);
  let angle = $state(0);
  let opacity = $state(100);
  let color = $state('#0b63ce');
  let faded = $state('#e5007d80');
  let font = $state('system');
  let tab = $state('photos');
  let pressed = $state(true);
  let dialogOpen = $state(false);
  let confirmOpen = $state(false);

  const menuItems: MenuItem[] = [
    { label: 'Duplicate', icon: Copy, shortcut: 'Ctrl+D', onselect: () => log('Duplicate') },
    { label: 'Lock', icon: Lock, disabled: true, onselect: () => log('Lock') },
    'separator',
    { label: 'Delete', icon: Trash, danger: true, onselect: () => log('Delete') }
  ];
</script>

<main class="mx-auto flex max-w-3xl flex-col gap-4 p-4 pb-40">
  <div class="flex flex-wrap items-end justify-between gap-3">
    <h1 class="text-3xl font-semibold">Components</h1>
    <ThemeSwitch />
  </div>

  <section>
    <h2>Button</h2>
    {#each variants as variant (variant)}
      <div class="row">
        <Button {variant}>{variant}</Button>
        <Button {variant} disabled>Disabled</Button>
        <Button {variant} loading>Loading</Button>
      </div>
    {/each}
  </section>

  <section>
    <h2>IconButton and Tooltip</h2>
    <div class="row">
      <IconButton label="Duplicate" shortcut="Ctrl+D" onclick={() => log('Duplicate')}>
        <Copy size={16} />
      </IconButton>
      <IconButton label="Lock" {pressed} onclick={() => (pressed = !pressed)}>
        <Lock size={16} />
      </IconButton>
      <IconButton label="Delete" disabled><Trash size={16} /></IconButton>
      <Tooltip text="Any element can have a tooltip" shortcut="?">
        {#snippet trigger(props)}
          <button {...props} type="button" class="ui-button">Hover or focus me</button>
        {/snippet}
      </Tooltip>
    </div>
  </section>

  <section>
    <h2>NumberField</h2>
    <div class="grid grid-cols-3 gap-3">
      <NumberField
        label="Width"
        unit="px"
        min={16}
        max={8000}
        bind:value={width}
        {...logged('Width')}
      />
      <NumberField label="Angle" unit="°" min={-180} max={180} bind:value={angle} />
      <NumberField label="Disabled" value={12} disabled />
    </div>
  </section>

  <section>
    <h2>Slider</h2>
    <Slider
      label="Opacity"
      defaultValue={100}
      format={(v) => `${v}%`}
      bind:value={opacity}
      {...logged('Opacity')}
    />
    <Slider label="Disabled" value={30} disabled />
  </section>

  <section>
    <h2>ColorField</h2>
    <div class="row">
      <ColorField label="Fill" bind:value={color} {...logged('Fill')} />
      <ColorField label="Half transparent" bind:value={faded} />
      <ColorField label="Disabled" value="#868e98" disabled />
    </div>
  </section>

  <section>
    <h2>Select and Menu</h2>
    <div class="row items-end">
      <Select
        label="Font"
        bind:value={font}
        items={[
          { value: 'system', label: 'System' },
          { value: 'serif', label: 'Serif' },
          { value: 'mono', label: 'Monospace', disabled: true }
        ]}
        onchange={(value) => log(`Font: ${value}`)}
      />
      <Select label="Disabled" value="a" items={[{ value: 'a', label: 'Nothing' }]} disabled />
      <Menu label="Actions" items={menuItems} />
      <Menu label="More actions" items={menuItems}>
        {#snippet icon()}<Ellipsis size={16} />{/snippet}
      </Menu>
      <Menu label="Disabled menu" items={[]} disabled />
    </div>
  </section>

  <section>
    <h2>Tabs</h2>
    <Tabs
      label="Library"
      bind:value={tab}
      tabs={[
        { value: 'photos', label: 'Photos' },
        { value: 'pngs', label: 'PNGs' },
        { value: 'off', label: 'Disabled', disabled: true }
      ]}
    >
      {#snippet panel(value)}<p class="text-muted">Panel: {value}</p>{/snippet}
    </Tabs>
  </section>

  <section>
    <h2>Dialog and ConfirmDialog</h2>
    <div class="row">
      <Button onclick={() => (dialogOpen = true)}>Rename design</Button>
      <Button variant="danger" onclick={() => (confirmOpen = true)}>Delete design</Button>
    </div>
  </section>

  <section>
    <h2>Toast</h2>
    <div class="row">
      <Button onclick={() => toasts.show('Background removed')}>Show a message</Button>
      <Button
        onclick={() =>
          toasts.show('Design deleted', { label: 'Undo', run: () => log('Undo delete') })}
      >
        Show a message with Undo
      </Button>
    </div>
  </section>

  <section>
    <h2>Spinner and EmptyState</h2>
    <Spinner />
    <EmptyState title="No photos yet" text="Paste, drop or choose a photo to start.">
      {#snippet icon()}<Image size={28} />{/snippet}
      <Button variant="primary">Choose a photo</Button>
    </EmptyState>
  </section>

  <section>
    <h2>Events</h2>
    <ol class="text-xs text-muted tabular-nums" data-testid="events">
      {#each events as event, index (index)}<li>{event}</li>{/each}
    </ol>
  </section>
</main>

<Dialog
  bind:open={dialogOpen}
  title="Rename design"
  description="The name is shown on your dashboard."
>
  <NumberField label="A field inside a dialog" bind:value={width} />
  {#snippet actions()}
    <Button onclick={() => (dialogOpen = false)}>Cancel</Button>
    <Button variant="primary" onclick={() => (dialogOpen = false)}>Rename design</Button>
  {/snippet}
</Dialog>

<ConfirmDialog
  bind:open={confirmOpen}
  title="Delete this design?"
  message="It cannot be brought back."
  confirmLabel="Delete design"
  onconfirm={() => toasts.show('Design deleted')}
/>

<style>
  section {
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 16px;
    border-radius: var(--radius-panel);
    background: var(--panel);
  }

  h2 {
    font-size: 16px;
    font-weight: 600;
  }

  .row {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
</style>
