<script lang="ts">
  // The menu of the selected items, or of the canvas itself, opened by a right-click or a long press
  // on the canvas.

  import type { Point } from '#lib/doc/geometry.ts';
  import PointMenu from '#lib/ui/PointMenu.svelte';
  import type { MenuItem } from '#lib/ui/MenuItems.svelte';
  import {
    commands,
    cutoutCommands,
    isCutoutBusy,
    lockLabel,
    selectedPhoto,
    selectedText,
    type Command,
    type CommandId,
    type Shell
  } from './commands.ts';
  import { keysOf } from './shortcuts.ts';
  import { getEditor } from './store.svelte.ts';
  import type { MenuTarget } from './tools/select.ts';

  let { shell }: { shell: Shell } = $props();

  const store = getEditor();
  let menu = $state<PointMenu>();
  let target = $state<MenuTarget>('selection');

  export function show(at: Point, on: MenuTarget) {
    target = on;
    if (items.length > 0) menu?.show(at);
  }

  function entry(
    id: CommandId,
    { danger = false, busy = false, label = commands[id].label } = {}
  ): MenuItem {
    const command: Command = commands[id];
    return {
      label,
      shortcut: keysOf(id),
      disabled: busy || !command.isEnabled(store),
      danger,
      onselect: () => command.run(store, shell)
    };
  }

  const ofCanvas = $derived(commands.unlockAll.isEnabled(store) ? [entry('unlockAll')] : []);
  const grouping = $derived(
    (['group', 'ungroup'] as const)
      .filter((id) => commands[id].isEnabled(store))
      .map((id) => entry(id))
  );
  const ofSelection = $derived<MenuItem[]>([
    ...(selectedPhoto(store)
      ? [
          entry('adjustPhoto'),
          entry('replacePhoto'),
          entry('fillDesign'),
          'separator' as const,
          ...cutoutCommands(store, shell).map((id) =>
            entry(id, { busy: isCutoutBusy(store, shell) })
          ),
          'separator' as const
        ]
      : []),
    ...(commands.copyLook.isEnabled(store) || commands.pasteLook.isEnabled(store)
      ? [entry('copyLook'), entry('pasteLook'), 'separator' as const]
      : []),
    ...(selectedText(store) ? [entry('editText'), 'separator' as const] : []),
    ...(commands.useAsFrame.isEnabled(store) ? [entry('useAsFrame'), 'separator' as const] : []),
    ...(grouping.length > 0 ? [...grouping, 'separator' as const] : []),
    entry('cut'),
    entry('copy'),
    entry('duplicate'),
    'separator',
    entry('toFront'),
    entry('forward'),
    entry('backward'),
    entry('toBack'),
    'separator',
    entry('toggleLock', { label: lockLabel(store, store.selection) }),
    entry('delete', { danger: true })
  ]);
  const items = $derived(target === 'canvas' ? ofCanvas : ofSelection);
</script>

<PointMenu bind:this={menu} label={target === 'canvas' ? 'Canvas' : 'Selection'} {items} />
