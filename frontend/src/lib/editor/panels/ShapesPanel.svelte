<script lang="ts">
  // Adds shapes: to the middle of the view, or drawn on the canvas.

  import type { ShapeChoice } from '#lib/doc/presets.ts';
  import { commands, type Shell } from '../commands.ts';
  import { getEditor } from '../store.svelte.ts';
  import { addShape } from '../tools/shape.ts';
  import ShapePicker from './ShapePicker.svelte';

  type Props = {
    shell: Shell;
    /** A shape was chosen, and the canvas is wanted next. */
    onchosen: () => void;
  };

  let { shell, onchosen }: Props = $props();

  const store = getEditor();
  const drawing = $derived(store.tool === 'shape');

  function choose(choice: ShapeChoice) {
    store.shapeChoice = choice.id;
    if (!drawing) addShape(store, choice, shell.middle());
    onchosen();
  }
</script>

<div class="flex flex-col gap-2">
  <ShapePicker value={drawing ? store.shapeChoice : undefined} onchoose={choose} />
  <label class="flex min-h-(--control-h) cursor-pointer items-center gap-2">
    <input
      type="checkbox"
      checked={drawing}
      disabled={!commands.shapeTool.isEnabled(store)}
      onchange={() => (drawing ? commands.selectTool : commands.shapeTool).run(store)}
    />
    Draw on the design
  </label>
  <p class="text-muted">
    {drawing
      ? 'Drag on the design to draw the chosen shape. Shift keeps it regular.'
      : 'Choose a shape to add it to the middle.'}
  </p>
</div>
