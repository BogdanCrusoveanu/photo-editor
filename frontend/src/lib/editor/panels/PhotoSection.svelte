<script lang="ts">
  // The shape of the selected photo or empty frame, and how the photo fits into it.

  import ShapeDrawing from '#lib/dashboard/ShapeDrawing.svelte';
  import { canEdit, canTransform, updateItems } from '#lib/doc/ops.ts';
  import { chooseShape } from '#lib/doc/photos.ts';
  import { SHAPES, shapeNames, type ShapeChoice, type ShapeId } from '#lib/doc/presets.ts';
  import type { PhotoItem, ShapeSpec } from '#lib/doc/types.ts';
  import Button from '#lib/ui/Button.svelte';
  import Slider from '#lib/ui/Slider.svelte';
  import { commands, type Command, type CommandId } from '../commands.ts';
  import { sliding } from '../sliding.ts';
  import { getEditor } from '../store.svelte.ts';
  import type { SectionProps } from './sections.ts';

  let { items, shell }: SectionProps = $props();

  /** The one photo or empty frame that this section is shown for. */
  const frame = $derived(items[0] as PhotoItem);

  const store = getEditor();

  const editable = $derived(canEdit(frame));
  const shape = $derived(frame.shape);

  /** What was chosen last. A square frame can be meant as a rectangle, which the design cannot say. */
  let chosen = $state.raw<{ frame: string; name: ShapeId } | null>(null);
  const name = $derived.by(() => {
    const names = shapeNames(frame);
    return names.find((name) => chosen?.frame === frame.id && name === chosen.name) ?? names[0];
  });

  /** One side length would change the frame, which can be locked in place. */
  const fits = ({ oneSide }: ShapeChoice) => !oneSide || frame.w === frame.h || canTransform(frame);

  function choose(choice: ShapeChoice) {
    chosen = { frame: frame.id, name: choice.id };
    store.change('Change shape', (doc) => chooseShape(doc, frame.id, choice));
  }

  /** A slider for one number of the shape. */
  function shaping(label: string, change: (shape: ShapeSpec, value: number) => ShapeSpec) {
    return sliding(store, label, (doc, value) =>
      updateItems(doc, [frame.id], (item) =>
        item.kind === 'photo' ? { shape: change(item.shape, value) } : {}
      )
    );
  }
  const radius = shaping('Change corner radius', (shape, percent) =>
    shape.kind === 'rect' ? { ...shape, radius: percent / 100 } : shape
  );
  const sides = shaping('Change sides', (shape, sides) =>
    shape.kind === 'polygon' ? { ...shape, sides } : shape
  );
  const points = shaping('Change points', (shape, points) =>
    shape.kind === 'star' ? { ...shape, points } : shape
  );
  const inner = shaping('Change inner size', (shape, percent) =>
    shape.kind === 'star' ? { ...shape, inner: percent / 100 } : shape
  );

  const percent = (value: number) => `${value}%`;
</script>

{#snippet button(id: CommandId, pressed?: boolean)}
  {const command: Command = $derived(commands[id])}
  <Button
    class="!px-2 text-xs aria-pressed:!border-accent aria-pressed:text-accent"
    aria-pressed={pressed}
    disabled={!command.isEnabled(store)}
    onclick={() => command.run(store, shell)}
  >
    {command.label}
  </Button>
{/snippet}

<div class="flex flex-col gap-4" title={editable ? undefined : 'Locked. Unlock to change it.'}>
  <div role="group" aria-label="Shape">
    <h3 class="ui-label mb-1">Shape</h3>
    <!-- As wide as their names need: three equal columns are too narrow for the longest one. -->
    <div class="grid grid-cols-[repeat(3,auto)] gap-1">
      {#each SHAPES as choice (choice.id)}
        <Button
          class="!justify-start !gap-1 !px-1 text-xs aria-pressed:!border-accent aria-pressed:shadow-[inset_0_0_0_1px_var(--accent)]"
          aria-pressed={name === choice.id}
          disabled={!editable || !fits(choice)}
          onclick={() => choose(choice)}
        >
          <span class="size-4 shrink-0">
            <ShapeDrawing shape={choice.shape} width={choice.oneSide ? 12 : 16} height={12} />
          </span>
          {choice.label}
        </Button>
      {/each}
    </div>

    <div class="mt-2 flex flex-col gap-2">
      <!-- New ones for another frame, so that no slide goes on in it. -->
      {#key frame.id}
        {#if shape.kind === 'rect'}
          <Slider
            label="Corner radius"
            value={Math.round(shape.radius * 100)}
            defaultValue={0}
            format={percent}
            disabled={!editable}
            {...radius}
          />
        {:else if shape.kind === 'polygon'}
          <Slider
            label="Sides"
            value={shape.sides}
            min={3}
            max={12}
            disabled={!editable}
            {...sides}
          />
        {:else if shape.kind === 'star'}
          <Slider
            label="Points"
            value={shape.points}
            min={3}
            max={12}
            defaultValue={5}
            disabled={!editable}
            {...points}
          />
          <Slider
            label="Inner size"
            value={Math.round(shape.inner * 100)}
            min={10}
            max={90}
            defaultValue={40}
            format={percent}
            disabled={!editable}
            {...inner}
          />
        {/if}
      {/key}
    </div>
  </div>

  <div role="group" aria-label="Photo in the shape">
    <h3 class="ui-label mb-1">Photo in the shape</h3>
    {#if frame.content}
      <div class="flex flex-wrap gap-1">
        {@render button('fillFrame', frame.content.fit === 'cover')}
        {@render button('fitInFrame', frame.content.fit === 'contain')}
        {@render button('resetPosition')}
        {@render button('matchRatio')}
        {@render button('adjustPhoto', store.adjusting !== null)}
      </div>
    {:else}
      <Button disabled={!editable} onclick={() => shell.replacePhoto(frame.id)}>Add a photo</Button>
    {/if}
  </div>
</div>
