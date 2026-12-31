<script lang="ts">
  // How far something is that is done to a photo, on the canvas. Pressing the ring gives it up.

  import X from '@lucide/svelte/icons/x';
  import { getEditor } from './store.svelte.ts';

  type Props = {
    /** Where its middle is, in design pixels. */
    x: number;
    y: number;
    /** From 0 to 1. */
    progress: number;
    label: string;
    stopLabel: string;
    onstop: () => void;
  };

  let { x, y, progress, label, stopLabel, onstop }: Props = $props();

  const store = getEditor();
</script>

<div
  class="absolute size-11 -translate-1/2"
  style:left="{store.view.x + x * store.view.zoom}px"
  style:top="{store.view.y + y * store.view.zoom}px"
>
  <progress class="sr-only" value={progress} aria-label={label}></progress>
  <button
    type="button"
    class="pointer-events-auto flex size-full items-center justify-center rounded-full bg-panel shadow-(--shadow-popup)"
    aria-label={stopLabel}
    title={stopLabel}
    onclick={onstop}
  >
    <svg class="absolute inset-0 -rotate-90" viewBox="0 0 44 44" aria-hidden="true">
      <g fill="none" stroke-width="3">
        <circle cx="22" cy="22" r="19" stroke="var(--border)" />
        <circle
          cx="22"
          cy="22"
          r="19"
          stroke="var(--accent)"
          pathLength="1"
          stroke-dasharray="{progress} 1"
        />
      </g>
    </svg>
    <X size={16} aria-hidden="true" />
  </button>
</div>
