<script lang="ts">
  // Font, colour, size, thickness and the rest of the look of the selected texts.

  import AlignCenter from '@lucide/svelte/icons/text-align-center';
  import AlignRight from '@lucide/svelte/icons/text-align-end';
  import AlignLeft from '@lucide/svelte/icons/text-align-start';
  import Bold from '@lucide/svelte/icons/bold';
  import Italic from '@lucide/svelte/icons/italic';
  import { canEdit } from '#lib/doc/ops.ts';
  import {
    colorsOf,
    MAX_OUTLINE,
    MAX_SIZE,
    MIN_SIZE,
    setFont,
    setOutline,
    setTextStyle,
    setWeight
  } from '#lib/doc/textItems.ts';
  import type { TextItem } from '#lib/doc/types.ts';
  import {
    findFont,
    fitWeight,
    fontFor,
    hasBold,
    isBold,
    weightRange,
    weightsOf
  } from '#lib/fonts/registry.ts';
  import { ownFonts } from '#lib/fonts/own.svelte.ts';
  import Button from '#lib/ui/Button.svelte';
  import ColorField from '#lib/ui/ColorField.svelte';
  import IconButton from '#lib/ui/IconButton.svelte';
  import NumberField from '#lib/ui/NumberField.svelte';
  import Slider from '#lib/ui/Slider.svelte';
  import { commands } from '../commands.ts';
  import { keysOf } from '../shortcuts.ts';
  import { sliding } from '../sliding.ts';
  import { getEditor } from '../store.svelte.ts';
  import FontPicker from './FontPicker.svelte';
  import { shared } from './properties.ts';
  import type { SectionProps } from './sections.ts';

  let { items }: SectionProps = $props();

  const store = getEditor();
  // The panel makes this section anew for another selection, so these are its items for good.
  const ids = store.selection;

  const QUICK_SIZES = [16, 24, 32, 48, 72, 96, 144];

  const editable = $derived(items.some(canEdit));
  const shown = $derived((editable ? items.filter(canEdit) : items) as TextItem[]);
  const first = $derived(shown[0]!);

  const same = <T,>(read: (item: TextItem) => T) =>
    shown.every((item) => read(item) === read(first));
  const sameFont = $derived(same((item) => `${item.font.source}:${item.font.family}`));
  const missing = $derived(
    // Not before it is known which fonts the user has.
    shown.filter((item) => !findFont(item.font) && (item.font.source !== 'own' || ownFonts.listed))
  );
  const missingNames = $derived([...new Set(missing.map((item) => item.font.family))].join(', '));
  const colors = $derived(colorsOf(store.doc));
  // As Bold and Italic toggle: only the texts whose font has that style count.
  const boldable = $derived(shown.filter((item) => hasBold(fontFor(item.font), item.italic)));
  const slantable = $derived(shown.filter((item) => fontFor(item.font).italic));

  // Thickness: of all the fonts together. Each text takes the nearest that its own has.
  const offered = $derived(shown.map((item) => weightsOf(fontFor(item.font), item.italic)));
  /** The thicknesses of a font without a range, when all texts have that one font and style. */
  const fixed = $derived.by(() => {
    const weights = offered[0]!;
    return sameFont && same((item) => item.italic) && !('min' in weights)
      ? [...weights].sort((a, b) => a - b)
      : null;
  });
  const lightest = $derived(Math.min(...offered.map((weights) => weightRange(weights).min)));
  const heaviest = $derived(Math.max(...offered.map((weights) => weightRange(weights).max)));
  const oneWeight = $derived(lightest === heaviest);
  const weight = $derived(shared(shown.map((item) => item.weight)));
  const shownWeight = $derived(Number.isNaN(weight) ? first.weight : weight);

  const size = $derived(shared(shown.map((item) => item.size)));
  const lineHeight = $derived(shared(shown.map((item) => item.lineHeight)));
  const outline = $derived(shared(shown.map((item) => item.stroke?.width ?? 0)));
  const outlined = $derived(shown.find((item) => (item.stroke?.width ?? 0) > 0));

  const resize = sliding(store, 'Change size', (doc, size) => setTextStyle(doc, ids, { size }));
  const thicken = sliding(store, 'Change thickness', (doc, value) =>
    setWeight(doc, ids, fixed ? fixed[value]! : value)
  );
  const paint = sliding<string>(store, 'Change colour', (doc, color) =>
    setTextStyle(doc, ids, { color })
  );
  const space = sliding(store, 'Change line height', (doc, lineHeight) =>
    setTextStyle(doc, ids, { lineHeight })
  );
  const widen = sliding(store, 'Change outline', (doc, width) => setOutline(doc, ids, { width }));
  const tint = sliding<string>(store, 'Change outline', (doc, color) =>
    setOutline(doc, ids, { color })
  );

  const aligns = [
    ['left', 'Align text left', AlignLeft],
    ['center', 'Centre text', AlignCenter],
    ['right', 'Align text right', AlignRight]
  ] as const;
</script>

<div
  role="group"
  aria-label="Text"
  class="flex flex-col gap-3"
  title={editable ? undefined : 'Locked. Unlock to change it.'}
>
  <h3 class="ui-label">Text</h3>
  {#if items.length === 1}
    <Button
      disabled={!commands.editText.isEnabled(store)}
      onclick={() => commands.editText.run(store)}
    >
      {commands.editText.label}
    </Button>
  {/if}

  <FontPicker
    value={sameFont ? first.font : null}
    disabled={!editable}
    onchoose={(font) => store.commit('Change font', (doc) => setFont(doc, ids, font))}
  />
  {#if missing.length > 0}
    <p class="text-danger" role="status">
      Font not found: {missingNames}. Inter is shown instead.
    </p>
  {/if}

  <ColorField
    label="Text colour"
    value={first.color}
    used={colors}
    disabled={!editable}
    {...paint}
  />

  <div class="flex flex-col gap-1">
    <NumberField
      label="Size"
      value={Number.isNaN(size) ? first.size : size}
      mixed={Number.isNaN(size)}
      unit="px"
      min={MIN_SIZE}
      max={MAX_SIZE}
      disabled={!editable}
      {...resize}
    />
    <div class="flex flex-wrap gap-1" role="group" aria-label="Quick sizes">
      {#each QUICK_SIZES as quick (quick)}
        <Button
          class="!px-2 text-xs aria-pressed:!border-accent aria-pressed:text-accent"
          aria-pressed={size === quick}
          disabled={!editable}
          onclick={() =>
            store.commit('Change size', (doc) => setTextStyle(doc, ids, { size: quick }))}
        >
          {quick}
        </Button>
      {/each}
    </div>
  </div>

  <div>
    <Slider
      label="Thickness"
      value={fixed
        ? fixed.indexOf(fitWeight(fontFor(first.font), shownWeight, first.italic))
        : Math.min(heaviest, Math.max(lightest, shownWeight))}
      min={fixed ? 0 : lightest}
      max={fixed ? fixed.length - 1 : heaviest}
      step={fixed ? 1 : 10}
      format={(value) =>
        Number.isNaN(weight) ? 'Mixed' : String(fixed ? fixed[value]! : Math.round(value))}
      mixed={Number.isNaN(weight)}
      disabled={!editable || oneWeight}
      {...thicken}
    />
    {#if oneWeight}
      <p class="ui-label">This font has one thickness only.</p>
    {/if}
  </div>

  <div class="flex flex-wrap gap-1">
    <IconButton
      label="Bold"
      shortcut={keysOf('bold')}
      pressed={boldable.length > 0 &&
        boldable.every((item) => isBold(fontFor(item.font), item.weight, item.italic))}
      disabled={!editable || boldable.length === 0}
      onclick={() => commands.bold.run(store)}
    >
      <Bold size={16} />
    </IconButton>
    <IconButton
      label={slantable.length > 0 ? 'Italic' : 'This font has no italic'}
      shortcut={keysOf('italic')}
      pressed={slantable.length > 0 && slantable.every((item) => item.italic)}
      disabled={!editable || slantable.length === 0}
      onclick={() => commands.italic.run(store)}
    >
      <Italic size={16} />
    </IconButton>
    {#each aligns as [align, label, Icon] (align)}
      <IconButton
        {label}
        pressed={shown.every((item) => item.align === align)}
        disabled={!editable}
        onclick={() => store.commit('Align text', (doc) => setTextStyle(doc, ids, { align }))}
      >
        <Icon size={16} />
      </IconButton>
    {/each}
  </div>

  <NumberField
    label="Line height"
    value={Number.isNaN(lineHeight) ? first.lineHeight : lineHeight}
    mixed={Number.isNaN(lineHeight)}
    min={0.5}
    max={4}
    step={0.1}
    precision={2}
    disabled={!editable}
    {...space}
  />

  <div role="group" aria-label="Outline" class="flex flex-col items-start gap-2">
    <NumberField
      label="Outline thickness"
      value={Number.isNaN(outline) ? (first.stroke?.width ?? 0) : outline}
      mixed={Number.isNaN(outline)}
      unit="px"
      min={0}
      max={MAX_OUTLINE}
      disabled={!editable}
      {...widen}
    />
    {#if outlined}
      <ColorField
        label="Outline colour"
        value={outlined.stroke!.color}
        used={colors}
        disabled={!editable}
        {...tint}
      />
    {/if}
  </div>
</div>
