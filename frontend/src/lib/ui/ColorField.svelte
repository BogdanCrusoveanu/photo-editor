<script lang="ts">
  import Pipette from '@lucide/svelte/icons/pipette';
  import { Popover } from 'bits-ui';
  import { hexToHsva, hsvaToHex, parseHex, type Hsva } from './color.ts';
  import { createGesture, type ChangeEvents } from './gesture.ts';
  import IconButton from './IconButton.svelte';
  import { recentColors } from './recent-colors.svelte.ts';
  import Slider from './Slider.svelte';

  type Props = ChangeEvents<string> & {
    label: string;
    /** `#rrggbb` or `#rrggbbaa`. */
    value: string;
    disabled?: boolean;
    /** Colours that are in use already, offered above the recent ones. */
    used?: readonly string[];
    /** Off for a colour whose opacity is set elsewhere: then it is always `#rrggbb`. */
    alpha?: boolean;
  };

  let {
    label,
    value = $bindable(),
    disabled = false,
    used = [],
    alpha = true,
    onpreview,
    oncommit,
    oncancel
  }: Props = $props();

  const gesture = createGesture(
    () => value,
    (next) => (value = next),
    () => ({
      onpreview,
      oncommit: (color) => {
        recentColors.add(color);
        oncommit?.(color);
      },
      oncancel
    })
  );

  // The picked hue and saturation are kept: a hex value loses them for black and grey.
  let picked = $state.raw<Hsva | null>(null);
  const hsva = $derived(picked && hsvaToHex(picked) === value ? picked : hexToHsva(value));
  const opaque = $derived(hsvaToHex({ ...hsva, a: 1 }));

  let draft = $state<string | null>(null);
  let dragging = false;

  const eyeDropper = (window as { EyeDropper?: new () => { open(): Promise<{ sRGBHex: string }> } })
    .EyeDropper;

  function pick(change: Partial<Hsva>) {
    picked = { ...hsva, ...change };
    draft = null;
    gesture.preview(hsvaToHex(picked));
  }

  /** As this field may have it. */
  const allowed = (color: string) => (alpha ? color : color.slice(0, 7));

  function choose(color: string) {
    draft = null;
    gesture.preview(allowed(color));
    gesture.commit();
  }

  const clamp = (n: number) => Math.min(1, Math.max(0, n));

  function point(event: PointerEvent) {
    const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
    pick({
      s: clamp((event.clientX - box.left) / box.width),
      v: clamp(1 - (event.clientY - box.top) / box.height)
    });
  }

  function areaKey(event: KeyboardEvent) {
    const amount = event.shiftKey ? 0.1 : 0.01;
    if (event.key === 'ArrowLeft') pick({ s: clamp(hsva.s - amount) });
    else if (event.key === 'ArrowRight') pick({ s: clamp(hsva.s + amount) });
    else if (event.key === 'ArrowUp') pick({ v: clamp(hsva.v + amount) });
    else if (event.key === 'ArrowDown') pick({ v: clamp(hsva.v - amount) });
    else return;
    event.preventDefault();
  }

  function typeHex(text: string) {
    draft = text;
    // Three digits may be the start of six, so they wait for Enter.
    const color = text.replace('#', '').length >= 6 ? parseHex(text) : null;
    if (color) gesture.preview(allowed(color));
  }

  function commitHex() {
    if (draft !== null) {
      const color = parseHex(draft);
      draft = null;
      if (!color) return gesture.cancel();
      gesture.preview(allowed(color));
    }
    gesture.commit();
  }

  function hexKey(event: KeyboardEvent) {
    if (event.key === 'Enter') {
      commitHex();
    } else if (event.key === 'Escape' && (draft !== null || gesture.active)) {
      event.preventDefault();
      event.stopPropagation();
      draft = null;
      gesture.cancel();
    }
  }

  async function sample() {
    if (!eyeDropper) return;
    try {
      const { sRGBHex } = await new eyeDropper().open();
      choose(hsvaToHex({ ...hexToHsva(sRGBHex), a: hsva.a }));
    } catch {
      // Closed with Escape.
    }
  }
</script>

{#snippet swatches(name: string, colors: readonly string[])}
  {#if colors.length}
    <div class="flex flex-wrap gap-1" role="group" aria-label={name}>
      {#each colors as color (color)}
        <button
          type="button"
          class="swatch ui-checkerboard cursor-pointer"
          aria-label="Use {color}"
          onclick={() => choose(color)}
        >
          <span style:background={color}></span>
        </button>
      {/each}
    </div>
  {/if}
{/snippet}

<div class="flex flex-col items-start gap-1">
  <span class="ui-label" aria-hidden="true">{label}</span>
  <Popover.Root
    onOpenChange={(open) => {
      if (!open) commitHex();
    }}
  >
    <Popover.Trigger class="ui-button !px-2" {disabled} aria-label="{label}: {value}">
      <span class="swatch ui-checkerboard"><span style:background={value}></span></span>
      <span class="tabular-nums">{value}</span>
    </Popover.Trigger>
    <Popover.Portal>
      <Popover.Content sideOffset={6} class="ui-popup w-64 !p-3" aria-label={label}>
        <div class="flex flex-col gap-2">
          <div
            class="area"
            style:--hue={hsva.h}
            role="slider"
            tabindex="0"
            aria-label="Saturation and brightness"
            aria-valuenow={Math.round(hsva.s * 100)}
            aria-valuetext="Saturation {Math.round(hsva.s * 100)}%, brightness {Math.round(
              hsva.v * 100
            )}%"
            onpointerdown={(event) => {
              if (event.button !== 0) return;
              event.currentTarget.setPointerCapture(event.pointerId);
              dragging = true;
              point(event);
            }}
            onpointermove={(event) => {
              if (dragging) point(event);
            }}
            onlostpointercapture={() => {
              dragging = false;
              gesture.commit();
            }}
            onkeydown={areaKey}
            onkeyup={gesture.commit}
          >
            <span class="thumb" style:left="{hsva.s * 100}%" style:top="{(1 - hsva.v) * 100}%"
            ></span>
          </div>
          <Slider
            label="Hue"
            value={Math.round(hsva.h)}
            max={359}
            format={(h) => `${h}°`}
            track="linear-gradient(to right, red, yellow, lime, cyan, blue, magenta, red)"
            onpreview={(h) => pick({ h })}
            oncommit={gesture.commit}
          />
          {#if alpha}
            <Slider
              label="Opacity"
              value={Math.round(hsva.a * 100)}
              format={(a) => `${a}%`}
              track="linear-gradient(to right, transparent, {opaque}), repeating-conic-gradient(#ccc 0 25%, #fff 0 50%) 0 0 / 12px 12px"
              onpreview={(a) => pick({ a: a / 100 })}
              oncommit={gesture.commit}
            />
          {/if}
          <div class="flex items-center gap-2">
            <input
              class="ui-input"
              aria-label="Hex colour"
              autocomplete="off"
              spellcheck="false"
              value={draft ?? value}
              oninput={(event) => typeHex(event.currentTarget.value)}
              onfocus={(event) => event.currentTarget.select()}
              onblur={commitHex}
              onkeydown={hexKey}
            />
            {#if eyeDropper}
              <IconButton label="Pick a colour from the screen" onclick={sample}>
                <Pipette size={16} />
              </IconButton>
            {/if}
          </div>
          {@render swatches('Colours in this design', used)}
          {@render swatches('Recent colours', recentColors.list)}
        </div>
      </Popover.Content>
    </Popover.Portal>
  </Popover.Root>
</div>

<style>
  .swatch {
    display: inline-block;
    width: 22px;
    height: 22px;
    flex: none;
    border-radius: 4px;
    box-shadow: 0 0 0 1px var(--border-strong);
  }

  .swatch > span {
    display: block;
    width: 100%;
    height: 100%;
    border-radius: inherit;
  }

  .area {
    position: relative;
    height: 140px;
    border-radius: var(--radius-control);
    background:
      linear-gradient(to top, #000, transparent),
      linear-gradient(to right, #fff, hsl(var(--hue) 100% 50%));
    cursor: crosshair;
    touch-action: none;
  }

  .thumb {
    position: absolute;
    width: 14px;
    height: 14px;
    transform: translate(-50%, -50%);
    border: 2px solid #fff;
    border-radius: 50%;
    box-shadow: 0 0 0 1px #000;
    pointer-events: none;
  }
</style>
