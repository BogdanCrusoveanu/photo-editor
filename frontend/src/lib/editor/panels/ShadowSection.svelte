<script lang="ts">
  // The shadow of the selected items. Turning it off removes it.

  import { changeShadows, defaultShadow, fromShadow, type ShadowSettings } from '#lib/doc/look.ts';
  import { canEdit, updateItems } from '#lib/doc/ops.ts';
  import type { DesignDoc } from '#lib/doc/types.ts';
  import ColorField from '#lib/ui/ColorField.svelte';
  import NumberField from '#lib/ui/NumberField.svelte';
  import Slider from '#lib/ui/Slider.svelte';
  import { sliding } from '../sliding.ts';
  import { getEditor } from '../store.svelte.ts';
  import { shared } from './properties.ts';
  import type { SectionProps } from './sections.ts';

  const MAX = 500;

  let { items }: SectionProps = $props();

  const store = getEditor();
  // The panel makes this section anew for another selection, so these are its items for good.
  const ids = store.selection;

  const editable = $derived(items.some(canEdit));
  const shown = $derived(editable ? items.filter(canEdit) : items);
  const shadows = $derived(shown.flatMap((item) => (item.shadow ? [fromShadow(item.shadow)] : [])));
  const on = $derived(shadows.length > 0);
  /** Some have a shadow and some do not. Ticking the box then adds the missing ones. */
  const partly = $derived(on && shadows.length < shown.length);
  const sharedOpacity = $derived(shared(shadows.map((shadow) => shadow.opacity)));
  /** Without a distance there is no direction. */
  const flat = $derived(shadows.every((shadow) => shadow.distance === 0));
  const first = $derived(shadows[0]);

  // Not shown, so it does not have to be reactive.
  // eslint-disable-next-line svelte/prefer-svelte-reactivity
  const angles = new Map<string, number>();
  const change = (doc: DesignDoc, values: Partial<ShadowSettings>) =>
    changeShadows(doc, ids, values, angles);

  const distance = sliding(store, 'Change shadow', (doc, distance) => change(doc, { distance }));
  const angle = sliding(store, 'Change shadow', (doc, angle) => change(doc, { angle }));
  const blur = sliding(store, 'Change shadow', (doc, blur) => change(doc, { blur }));
  const color = sliding<string>(store, 'Change shadow', (doc, color) => change(doc, { color }));
  const opacity = sliding(store, 'Change shadow', (doc, percent) =>
    change(doc, { opacity: percent / 100 })
  );

  function toggle(wanted: boolean) {
    store.change(wanted ? 'Add shadow' : 'Remove shadow', (doc) =>
      updateItems(doc, ids, (item) => {
        if (!wanted) return item.shadow ? { shadow: null } : {};
        return item.shadow ? {} : { shadow: defaultShadow(doc) };
      })
    );
  }

  const field = (key: 'distance' | 'angle' | 'blur') => {
    const value = shared(shadows.map((shadow) => shadow[key]));
    return { value: Number.isNaN(value) ? shadows[0]![key] : value, mixed: Number.isNaN(value) };
  };
</script>

<div
  role="group"
  aria-label="Shadow"
  class="flex flex-col items-start gap-2"
  title={editable ? undefined : 'Locked. Unlock to change it.'}
>
  <label class="flex items-center gap-2">
    <input
      type="checkbox"
      checked={on && !partly}
      indeterminate={partly}
      disabled={!editable}
      onchange={(event) => toggle(event.currentTarget.checked)}
    />
    <span class="ui-label">Shadow</span>
  </label>
  {#if on && first}
    <NumberField
      label="Shadow distance"
      {...field('distance')}
      unit="px"
      min={0}
      max={MAX}
      disabled={!editable}
      {...distance}
    />
    <NumberField
      label="Shadow angle"
      {...field('angle')}
      unit="°"
      min={0}
      max={360}
      disabled={!editable || flat}
      {...angle}
    />
    <NumberField
      label="Shadow blur"
      {...field('blur')}
      unit="px"
      min={0}
      max={MAX}
      disabled={!editable}
      {...blur}
    />
    <ColorField
      label="Shadow colour"
      value={first.color}
      alpha={false}
      disabled={!editable}
      {...color}
    />
    <div class="self-stretch">
      <Slider
        label="Shadow opacity"
        value={Math.round(first.opacity * 100)}
        format={(percent) => (Number.isNaN(sharedOpacity) ? 'Mixed' : `${percent}%`)}
        mixed={Number.isNaN(sharedOpacity)}
        disabled={!editable}
        {...opacity}
      />
    </div>
  {/if}
</div>
