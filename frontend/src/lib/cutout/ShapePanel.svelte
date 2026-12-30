<script lang="ts">
  import { untrack } from 'svelte';
  import { shapeNames, type ShapeChoice, type ShapeId } from '#lib/doc/presets.ts';
  import { naturalRatio } from '#lib/doc/shapes.ts';
  import type { ShapeSpec } from '#lib/doc/types.ts';
  import ShapePicker from '#lib/editor/panels/ShapePicker.svelte';
  import Button from '#lib/ui/Button.svelte';
  import Slider from '#lib/ui/Slider.svelte';
  import BoxFields from './BoxFields.svelte';
  import { centred } from './boxes.ts';
  import { shapeBox } from './compose.ts';
  import type { CutoutSession, Values } from './session.svelte.ts';

  let { session }: { session: CutoutSession } = $props();

  const shape = $derived(session.values.shape);
  const placed = $derived(session.values.placement !== null);

  /** Width per height that a shape keeps. `null`: it takes that of the crop. */
  function ratioOf({ id, shape, oneSide }: ShapeChoice): number | null {
    if (oneSide || id === 'heart') return 1;
    return shape.kind === 'polygon' || shape.kind === 'star' ? naturalRatio(shape) : null;
  }

  /** What was chosen last, because a square and a rectangle can be the same shape. */
  let chosen = $state.raw<ShapeId | undefined>(
    untrack(() =>
      session.values.shapeRatio === 1 && session.values.shape?.kind === 'rect'
        ? 'square'
        : undefined
    )
  );
  const name = $derived.by(() => {
    if (!shape) return undefined;
    const [w, h] = session.values.shapeRatio === 1 ? [1, 1] : [2, 1];
    const names = shapeNames({ shape, w, h });
    return names.find((name) => name === chosen) ?? names[0];
  });

  /** The values for another shape. A shape that was placed by hand stays where it is. */
  function shaped(shape: ShapeSpec, shapeRatio: number | null): Partial<Values> {
    const { placement } = session.values;
    return { shape, shapeRatio, placement: placement && centred(placement, shapeRatio) };
  }

  function choose(choice: ShapeChoice) {
    chosen = choice.id;
    session.change(shaped(choice.shape, ratioOf(choice)));
  }

  function place(byHand: boolean) {
    session.change({ placement: byHand ? shapeBox(session.input) : null });
  }

  /** A slider for one number of the shape. */
  const sliding = (next: (value: number) => ShapeSpec, keepsRatio = false) => ({
    onpreview(value: number) {
      const spec = next(value);
      const ratio =
        keepsRatio || (spec.kind !== 'polygon' && spec.kind !== 'star')
          ? session.values.shapeRatio
          : naturalRatio(spec);
      session.preview(shaped(spec, ratio));
    },
    oncommit: () => session.commit(),
    oncancel: () => session.cancel()
  });

  const percent = (value: number) => `${value}%`;
  const fixedSide = $derived(session.values.shapeRatio === 1);

  /** The placed shape, measured from the corner of the crop as the preview shows it. */
  const crop = $derived(session.values.crop);
  const box = $derived.by(() => {
    const { x, y, w, h } = shapeBox(session.input);
    return { x: x - crop.x, y: y - crop.y, w, h };
  });
</script>

<div class="flex flex-col gap-3">
  <ShapePicker value={name} onchoose={choose} />
  <Button
    disabled={!shape}
    onclick={() => session.change({ shape: null, shapeRatio: null, placement: null })}
  >
    No shape
  </Button>

  {#if shape}
    {#if shape.kind === 'rect'}
      <Slider
        label="Corner radius"
        value={Math.round(shape.radius * 100)}
        defaultValue={0}
        format={percent}
        {...sliding((v) => ({ kind: 'rect', radius: v / 100 }), true)}
      />
    {:else if shape.kind === 'polygon'}
      <Slider
        label="Sides"
        value={shape.sides}
        min={3}
        max={12}
        {...sliding((v) => ({ kind: 'polygon', sides: v }))}
      />
    {:else if shape.kind === 'star'}
      <Slider
        label="Points"
        value={shape.points}
        min={3}
        max={12}
        defaultValue={5}
        {...sliding((v) => ({ ...shape, points: v }))}
      />
      <Slider
        label="Inner size"
        value={Math.round(shape.inner * 100)}
        min={10}
        max={90}
        defaultValue={40}
        format={percent}
        {...sliding((v) => ({ ...shape, inner: v / 100 }))}
      />
    {/if}
    <label class="flex min-h-(--control-h) cursor-pointer items-center gap-2">
      <input type="checkbox" checked={placed} onchange={(e) => place(e.currentTarget.checked)} />
      Place by hand
    </label>
    {#if placed}
      <BoxFields
        {box}
        bounds={{ x: 0, y: 0, w: crop.w, h: crop.h }}
        ratio={session.values.shapeRatio}
        onpreview={(next) =>
          session.preview({ placement: { ...next, x: next.x + crop.x, y: next.y + crop.y } })}
        oncommit={() => session.commit()}
        oncancel={() => session.cancel()}
      />
    {/if}
    <p class="text-muted">
      {placed
        ? `Drag the shape to move it, and its corners to resize it.${fixedSide ? ' It keeps equal sides.' : ''}`
        : 'The shape is in the middle, as large as it fits.'}
    </p>
  {:else}
    <p class="text-muted">Choose a shape to cut the photo to.</p>
  {/if}
</div>
