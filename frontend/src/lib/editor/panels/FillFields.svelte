<script lang="ts">
  // A fill: of the design's background, or of shapes.

  import { backgroundAs } from '#lib/doc/resizeDoc.ts';
  import type { DesignDoc, Fill } from '#lib/doc/types.ts';
  import ColorField from '#lib/ui/ColorField.svelte';
  import Select from '#lib/ui/Select.svelte';
  import Slider from '#lib/ui/Slider.svelte';
  import { sliding } from '../sliding.ts';
  import { getEditor } from '../store.svelte.ts';

  type Props = {
    /** What the fill is of, as in "Background". */
    label: string;
    /** What the fields show. */
    fill: Fill;
    /** The design with every fill that they are about changed. */
    apply: (doc: DesignDoc, change: (fill: Fill) => Fill) => DesignDoc;
    /** The colour that a transparent fill gets. */
    fallback?: string;
    disabled?: boolean;
    /** The fills are of several kinds. Only choosing one kind for all is offered then. */
    mixed?: boolean;
  };

  let {
    label,
    fill,
    apply,
    fallback = '#ffffff',
    disabled = false,
    mixed = false
  }: Props = $props();

  const store = getEditor();
  const undo = $derived(`Change ${label.toLowerCase()}`);

  /** One colour or number of the fill, while it is picked. */
  const filling = <T,>(change: (fill: Fill, value: T) => Fill) =>
    sliding<T>(store, `Change ${label.toLowerCase()}`, (doc, value) =>
      apply(doc, (fill) => change(fill, value))
    );
  const color = filling((fill, color: string) =>
    fill.kind === 'solid' ? { ...fill, color } : fill
  );
  const from = filling((fill, from: string) => (fill.kind === 'linear' ? { ...fill, from } : fill));
  const to = filling((fill, to: string) => (fill.kind === 'linear' ? { ...fill, to } : fill));
  const angle = filling((fill, angle: number) =>
    fill.kind === 'linear' ? { ...fill, angle } : fill
  );

  function choose(kind: Fill['kind']) {
    store.commit(undo, (doc) =>
      apply(doc, (fill) =>
        backgroundAs(fill.kind === 'none' ? { kind: 'solid', color: fallback } : fill, kind)
      )
    );
  }

  const kinds: { value: Fill['kind']; label: string }[] = [
    { value: 'none', label: 'Transparent' },
    { value: 'solid', label: 'Colour' },
    { value: 'linear', label: 'Gradient' }
  ];
</script>

<div role="group" aria-label={label} class="flex flex-col items-start gap-2">
  <Select
    {label}
    items={kinds}
    {disabled}
    placeholder="Mixed"
    bind:value={() => (mixed ? '' : fill.kind) as Fill['kind'], choose}
  />
  {#if mixed}
    <!-- The colours of one kind would leave the others as they are. -->
  {:else if fill.kind === 'solid'}
    <ColorField label="{label} colour" value={fill.color} {disabled} {...color} />
  {:else if fill.kind === 'linear'}
    <ColorField label="From" value={fill.from} {disabled} {...from} />
    <ColorField label="To" value={fill.to} {disabled} {...to} />
    <div class="w-full">
      <Slider
        label="Angle"
        value={fill.angle}
        max={359}
        defaultValue={180}
        format={(degrees) => `${degrees}°`}
        {disabled}
        {...angle}
      />
    </div>
  {/if}
</div>
