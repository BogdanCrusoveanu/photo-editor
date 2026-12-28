<script lang="ts">
  import { onDestroy } from 'svelte';
  import { createGesture, type ChangeEvents } from './gesture.ts';
  import { fitNumber } from './number.ts';

  type Props = ChangeEvents<number> & {
    label: string;
    value: number;
    min?: number;
    max?: number;
    step?: number;
    /** Double-click, Delete or Backspace goes back to this. */
    defaultValue?: number;
    disabled?: boolean;
    /** `value` stands for several that differ, so a key or a reset to it is a change too. */
    mixed?: boolean;
    /** How the value is shown and read out. */
    format?: (value: number) => string;
    /** A CSS background for the track, such as a hue gradient. */
    track?: string;
  };

  let {
    label,
    value = $bindable(),
    min = 0,
    max = 100,
    step = 1,
    defaultValue,
    disabled = false,
    mixed = false,
    format = String,
    track,
    onpreview,
    oncommit,
    oncancel
  }: Props = $props();

  const id = $props.id();

  const gesture = createGesture(
    () => value,
    (next) => (value = next),
    () => ({ onpreview, oncommit, oncancel })
  );
  // Not every browser reports a blur when the focused element goes away.
  onDestroy(() => gesture.commit());

  /** What the pointer does. A drag is `dropped` when Escape ended it before the pointer let go. */
  let drag: 'none' | 'active' | 'dropped' = 'none';

  function letGo() {
    // A browser may still send an `input` with this release, and a dropped drag ignores that too.
    setTimeout(() => (drag = 'none'));
  }

  function input({ currentTarget }: { currentTarget: HTMLInputElement }) {
    if (drag === 'dropped') currentTarget.value = String(value);
    else gesture.preview(currentTarget.valueAsNumber, mixed);
  }

  /** How many steps each key moves. */
  const KEYS: Record<string, number> = {
    ArrowLeft: -1,
    ArrowDown: -1,
    ArrowRight: 1,
    ArrowUp: 1,
    PageDown: -10,
    PageUp: 10,
    Home: -Infinity,
    End: Infinity
  };

  // The browser would report every key repeat as a finished change, so keys are handled here.
  function keydown(event: KeyboardEvent) {
    if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault();
      reset();
      return;
    }
    if (event.key === 'Escape' && gesture.active) {
      // Keeps a surrounding dialog or popover open.
      event.preventDefault();
      event.stopPropagation();
      if (drag === 'active') drag = 'dropped';
      gesture.cancel();
      return;
    }
    const steps = KEYS[event.key];
    if (steps === undefined) return;
    event.preventDefault();
    const amount = steps * step * (event.shiftKey ? 10 : 1);
    gesture.preview(fitNumber(value + amount, { min, max, precision: 4 }), mixed);
  }

  function reset() {
    if (defaultValue === undefined || disabled) return;
    gesture.preview(defaultValue, mixed);
    gesture.commit();
  }
</script>

<div class="flex flex-col gap-1">
  <div class="flex justify-between gap-2">
    <label class="ui-label" for={id}>{label}</label>
    <span class="ui-label tabular-nums" aria-hidden="true">{format(value)}</span>
  </div>
  <input
    {id}
    {min}
    {max}
    {step}
    {disabled}
    {value}
    type="range"
    class={['slider', track && 'tracked']}
    style:--track={track}
    aria-valuetext={format(value)}
    oninput={input}
    onpointerdown={() => (drag = 'active')}
    onchange={gesture.commit}
    onpointerup={() => {
      gesture.commit();
      letGo();
    }}
    onpointercancel={() => {
      gesture.cancel();
      letGo();
    }}
    onkeydown={keydown}
    onkeyup={gesture.commit}
    onblur={gesture.commit}
    ondblclick={reset}
  />
</div>

<style>
  .slider {
    width: 100%;
    height: var(--control-h);
    accent-color: var(--accent);
    cursor: pointer;
  }

  .slider:disabled {
    cursor: default;
    opacity: 0.5;
  }

  .tracked {
    appearance: none;
    background: transparent;
  }

  .tracked::-webkit-slider-runnable-track {
    height: 12px;
    border-radius: 6px;
    background: var(--track);
  }

  .tracked::-moz-range-track {
    height: 12px;
    border-radius: 6px;
    background: var(--track);
  }

  .tracked::-webkit-slider-thumb {
    appearance: none;
    width: 18px;
    height: 18px;
    margin-top: -3px;
    border: 3px solid #fff;
    border-radius: 50%;
    background: transparent;
    box-shadow: 0 0 0 1px #000;
  }

  .tracked::-moz-range-thumb {
    width: 12px;
    height: 12px;
    border: 3px solid #fff;
    border-radius: 50%;
    background: transparent;
    box-shadow: 0 0 0 1px #000;
  }
</style>
