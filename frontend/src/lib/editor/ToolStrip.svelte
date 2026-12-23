<script lang="ts">
  import Images from '@lucide/svelte/icons/images';
  import Layers from '@lucide/svelte/icons/layers';
  import LayoutGrid from '@lucide/svelte/icons/layout-grid';
  import Shapes from '@lucide/svelte/icons/shapes';
  import SlidersHorizontal from '@lucide/svelte/icons/sliders-horizontal';
  import Type from '@lucide/svelte/icons/type';
  import type { Panel, Panels } from './panels.svelte.ts';

  type Props = {
    panels: Panels;
    /** Along the bottom instead of down the left side. */
    narrow: boolean;
  };

  let { panels, narrow }: Props = $props();

  const all: { panel: Panel; label: string; icon: typeof Images }[] = [
    { panel: 'photos', label: 'Photos', icon: Images },
    { panel: 'layers', label: 'Layers', icon: Layers },
    { panel: 'collage', label: 'Collage', icon: LayoutGrid },
    { panel: 'shapes', label: 'Shapes', icon: Shapes },
    { panel: 'text', label: 'Text', icon: Type },
    { panel: 'properties', label: 'Properties', icon: SlidersHorizontal }
  ];
  // A wide screen has the properties on the right, without a button.
  const buttons = $derived(narrow ? all : all.filter(({ panel }) => panel !== 'properties'));
</script>

<nav
  class={[
    'flex shrink-0 gap-1 border-border bg-panel p-1',
    narrow ? 'border-t' : 'w-14 flex-col overflow-y-auto border-r'
  ]}
  aria-label="Tools"
>
  {#each buttons as { panel, label, icon: Icon } (panel)}
    {const open = $derived(panels.isOpen(panel, narrow))}
    <button
      type="button"
      class={[
        'flex min-w-0 flex-col items-center gap-1 rounded-control py-2 text-xs hover:bg-bg',
        narrow && 'flex-1',
        open && 'bg-bg text-accent'
      ]}
      aria-pressed={open}
      data-panel={panel}
      onclick={() => panels.toggle(panel, narrow)}
    >
      <Icon size={20} aria-hidden="true" />
      <span class="max-w-full truncate">{label}</span>
    </button>
  {/each}
</nav>
