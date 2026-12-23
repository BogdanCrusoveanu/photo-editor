<script lang="ts">
  // The menu of the selected items, opened by a right-click or a long press on the canvas.

  import type { Point } from '#lib/doc/geometry.ts';
  import PointMenu from '#lib/ui/PointMenu.svelte';
  import type { MenuItem } from '#lib/ui/MenuItems.svelte';
  import { commands } from './commands.ts';
  import { keysOf } from './shortcuts.ts';
  import { getEditor } from './store.svelte.ts';

  const store = getEditor();
  let menu = $state<PointMenu>();

  export function show(at: Point) {
    menu?.show(at);
  }

  type Id = 'duplicate' | 'delete' | 'forward' | 'backward' | 'toFront' | 'toBack';

  function entry(id: Id, danger = false): MenuItem {
    const command = commands[id];
    return {
      label: command.label,
      shortcut: keysOf(id),
      disabled: !command.isEnabled(store),
      danger,
      onselect: () => command.run(store)
    };
  }

  const items = $derived<MenuItem[]>([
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
