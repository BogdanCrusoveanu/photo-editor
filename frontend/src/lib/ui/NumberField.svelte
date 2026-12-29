<script lang="ts">
  import { onDestroy } from 'svelte';
  import { createGesture, type ChangeEvents } from './gesture.ts';
  import { fitNumber, parseNumber } from './number.ts';

  type Props = ChangeEvents<number> & {
    label: string;
    value: number;
    unit?: string;
    min?: number;
    max?: number;
    step?: number;
    precision?: number;
    disabled?: boolean;
    /** Shown under the field, and read with it. */
    error?: string;
    /** Several things have different values. The field says so until a number is typed. */
    mixed?: boolean;
    /** How the value is shown and read out, instead of with `unit`. */
    format?: (value: number) => string;
    /** Reads typed text, instead of as a number with `unit`. Returns null for what it cannot read. */
    parse?: (text: string) => number | null;
  };

  let {
    label,
    value = $bindable(),
    unit = '',
    min,
    max,
    step = 1,
    precision = 2,
    disabled = false,
    error = '',
    mixed = false,
    format = (n: number) => `${fitNumber(n, { precision })}${unit && ` ${unit}`}`,
    parse = (text: string) => parseNumber(text, unit),
    onpreview,
    oncommit,
    oncancel
  }: Props = $props();

  const id = $props.id();
  let input: HTMLInputElement;
  /** The typed text, until it is committed. */
  let draft = $state<string | null>(null);
  let drag: { x: number; from: number; moved: boolean } | null = null;

  const gesture = createGesture(
    () => value,
    (next) => (value = next),
    () => ({ onpreview, oncommit, oncancel })
  );

  const fit = (n: number) => fitNumber(n, { min, max, precision });
  const shown = $derived(mixed ? 'Mixed' : format(value));
  // Not every browser reports a blur when the focused element goes away.
  // What was only typed is dropped: it was never shown, and may be meant for something that is gone.
  onDestroy(() => gesture.commit());

  function type(text: string) {
    draft = text;
    const n = parse(text);
    // Half-typed numbers below the minimum are not shown on the canvas.
    if (n !== null && fit(n) === fitNumber(n, { precision })) gesture.preview(fit(n), mixed);
  }

  function commit() {
    if (draft !== null) {
      const n = parse(draft);
      if (n === null) return cancel();
      draft = null;
      gesture.preview(fit(n), mixed);
    }
    gesture.commit();
  }

  function cancel() {
    draft = null;
    gesture.cancel();
  }

  function keydown(event: KeyboardEvent) {
    if (event.key === 'Enter') {
      // Text that is no number must not submit a surrounding form with the old value.
      if (draft !== null && parse(draft) === null) event.preventDefault();
      commit();
    } else if (event.key === 'Escape' && (draft !== null || gesture.active)) {
      // Keeps a surrounding dialog or popover open.
      event.preventDefault();
      event.stopPropagation();
      cancel();
    } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault();
      const from = (draft === null ? null : parse(draft)) ?? (mixed ? null : value);
      // There is no number to step from.
      if (from === null) return;
      const amount = step * (event.shiftKey ? 10 : 1);
      draft = null;
      gesture.preview(fit(from + (event.key === 'ArrowUp' ? amount : -amount)), mixed);
    }
  }

  function keyup(event: KeyboardEvent) {
    if (event.key === 'ArrowUp' || event.key === 'ArrowDown') commit();
  }

  function pointerdown(event: PointerEvent) {
    if (disabled || mixed || event.button !== 0) return;
    event.preventDefault();
    commit();
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    drag = { x: event.clientX, from: value, moved: false };
  }

  function pointermove(event: PointerEvent) {
    if (!drag) return;
    const distance = event.clientX - drag.x;
    drag.moved ||= Math.abs(distance) >= 3;
    if (!drag.moved) return;
    gesture.preview(fit(drag.from + Math.round(distance) * step * (event.shiftKey ? 10 : 1)));
  }

  function pointerup() {
    if (!drag) return;
    if (!drag.moved) input.focus();
    drag = null;
    gesture.commit();
  }

  function dragCancel() {
    if (!drag) return;
    drag = null;
    cancel();
  }
</script>

<svelte:window
  onkeydown={(event) => {
    if (event.key === 'Escape') dragCancel();
  }}
/>

<div class="flex flex-col gap-1">
  <!-- Dragging is a shortcut; the input does the same from the keyboard. -->
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
  <label
    class={['ui-label touch-none select-none', !disabled && !mixed && 'cursor-ew-resize']}
    for={id}
    onpointerdown={pointerdown}
    onpointermove={pointermove}
    onpointerup={pointerup}
    onlostpointercapture={dragCancel}
    onclick={(event) => event.preventDefault()}
  >
    {label}
  </label>
  <input
    bind:this={input}
    {id}
    {disabled}
    class="ui-input"
    type="text"
    autocomplete="off"
    role="spinbutton"
    aria-valuenow={mixed ? undefined : value}
    aria-valuemin={min}
    aria-valuemax={max}
    aria-valuetext={shown}
    aria-invalid={error ? true : undefined}
    aria-describedby={error ? `${id}-error` : undefined}
    value={draft ?? shown}
    oninput={(event) => type(event.currentTarget.value)}
    onfocus={(event) => event.currentTarget.select()}
    onblur={commit}
    onkeydown={keydown}
    onkeyup={keyup}
  />
  <!-- Always there, so that a new message is read, after what is being typed. -->
  <p id="{id}-error" class={error ? 'text-xs text-danger' : 'sr-only'} aria-live="polite">
    {error}
  </p>
</div>
