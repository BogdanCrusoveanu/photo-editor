<script lang="ts">
  // The menu of the selected items, opened by a right-click or a long press on the canvas.

  import type { Point } from '#lib/doc/geometry.ts';
  import PointMenu from '#lib/ui/PointMenu.svelte';
  import type { MenuItem } from '#lib/ui/MenuItems.svelte';
  import { commands, selectedPhoto, type Command, type CommandId, type Shell } from './commands.ts';
  import { keysOf } from './shortcuts.ts';
  import { getEditor } from './store.svelte.ts';

  let { shell }: { shell: Shell } = $props();

  const store = getEditor();
  let menu = $state<PointMenu>();

  export function show(at: Point) {
    menu?.show(at);
  }

  function entry(id: CommandId, danger = false): MenuItem {
    const command: Command = commands[id];
    return {
      label: command.label,
      shortcut: keysOf(id),
      disabled: !command.isEnabled(store),
      danger,
      onselect: () => command.run(store, shell)
    };
  }

  const items = $derived<MenuItem[]>([
    ...(selectedPhoto(store)
      ? [entry('adjustPhoto'), entry('replacePhoto'), entry('fillDesign'), 'separator' as const]
      : []),
    entry('duplicate'),
    'separator',
    entry('toFront'),
    entry('forward'),
    entry('backward'),
    entry('toBack'),
    'separator',
    entry('delete', true)
  ]);
</script>

<PointMenu bind:this={menu} label="Selection" {items} />
