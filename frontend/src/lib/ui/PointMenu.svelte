<script lang="ts">
  // A menu at a point of the window, for a right-click or a long press.

  import { DropdownMenu } from 'bits-ui';
  import MenuItems, { type MenuItem } from './MenuItems.svelte';

  type Props = {
    /** What the menu is for. */
    label: string;
    items: MenuItem[];
  };

  let { label, items }: Props = $props();

  let open = $state(false);
  let point = $state.raw({ x: 0, y: 0 });
  let content = $state<HTMLElement | null>(null);
  const anchor = $derived({ getBoundingClientRect: () => DOMRect.fromRect(point) });

  export function show(at: { x: number; y: number }) {
    point = at;
    open = true;
  }

  /** Another right-click takes the place of this one. What it is on can then call `show` again. */
  function replace(event: MouseEvent) {
    if (!open) return;
    if (content?.contains(event.target as Node)) event.preventDefault();
    else open = false;
  }
</script>

<svelte:window oncontextmenucapture={replace} />

<DropdownMenu.Root bind:open>
  <DropdownMenu.Portal>
    <!-- Without `preventScroll` the page behind still hears the pointer, so a right-click there does not
      open the browser's own menu on top of this one. -->
    <DropdownMenu.Content
      bind:ref={content}
      customAnchor={anchor}
      side="right"
      align="start"
      sideOffset={2}
      collisionPadding={8}
      preventScroll={false}
      class="ui-popup min-w-48 outline-none"
      aria-label={label}
    >
      <MenuItems {items} />
    </DropdownMenu.Content>
  </DropdownMenu.Portal>
</DropdownMenu.Root>
