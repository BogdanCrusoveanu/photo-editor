<script lang="ts">
  // Typing in a text item: a textarea that lies exactly on it. Its letters are see-through, because
  // the canvas under it shows them as they will be, and the textarea has the caret and the selection.

  import { untrack } from 'svelte';
  import { setText } from '#lib/doc/textItems.ts';
  import type { TextItem } from '#lib/doc/types.ts';
  import { cssFont } from '#lib/fonts/registry.ts';
  import { commands, type Shell } from './commands.ts';
  import { getEditor } from './store.svelte.ts';

  type Props = {
    shell: Shell;
    /** The wheel over the text moves the view, as it does beside it. */
    onwheel: (event: WheelEvent) => void;
  };

  let { shell, onwheel }: Props = $props();

  const store = getEditor();

  const item = $derived(
    store.editing === null
      ? undefined
      : (store.doc.items.find((item) => item.id === store.editing) as TextItem | undefined)
  );

  let field = $state<HTMLTextAreaElement>();

  // Something else was selected, such as in the layers panel.
  $effect(() => {
    const { editing, selection } = store;
    if (editing !== null && !selection.includes(editing)) untrack(() => store.finish());
  });

  /** A press anywhere else ends the typing, before it does what it is for. */
  function leave(event: PointerEvent) {
    if (store.editing !== null && event.target !== field) store.finish();
  }

  function type(event: Event & { currentTarget: HTMLTextAreaElement }) {
    const { value } = event.currentTarget;
    const id = store.editing!;
    store.change('Edit text', (doc) => setText(doc, id, value));
  }

  function key(event: KeyboardEvent) {
    const mod = event.ctrlKey || event.metaKey;
    const letter = event.key.toLowerCase();
    if (event.key === 'Escape' && !event.isComposing) store.finish();
    else if (mod && !event.altKey && letter === 'b') commands.bold.run(store);
    else if (mod && !event.altKey && letter === 'i') commands.italic.run(store);
    else if (mod && !event.altKey && letter === 's') commands.save.run(store, shell);
    else return;
    event.preventDefault();
    event.stopPropagation();
  }

  function focus(node: HTMLTextAreaElement) {
    field = node;
    node.focus({ preventScroll: true });
    // A new text is there to be typed over.
    if (untrack(() => store.mode.kind === 'editText' && store.mode.isNew)) node.select();
    else node.setSelectionRange(node.value.length, node.value.length);
    // Not passive, or the browser would zoom the page.
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      onwheel(event);
    };
    node.addEventListener('wheel', wheel, { passive: false });
    return () => node.removeEventListener('wheel', wheel);
  }
</script>

<svelte:window onpointerdowncapture={leave} />

{#if item}
  {const { zoom, x, y } = $derived(store.view)}
  <div class="pointer-events-none absolute inset-0 overflow-hidden">
    {#key item.id}
      <textarea
        class="pointer-events-auto absolute top-0 left-0 origin-top-left"
        aria-label="Text on the design"
        dir="auto"
        spellcheck="false"
        value={item.text}
        style:width="{item.w}px"
        style:height="{item.h}px"
        style:font={cssFont(item)}
        style:line-height={item.lineHeight}
        style:text-align={item.align}
        style:outline-width="{1 / zoom}px"
        style:transform="translate({x + item.x * zoom}px, {y +
          item.y * zoom}px)
        rotate({item.rotation}deg) scale({zoom *
          (item.flipX ? -1 : 1)}, {zoom * (item.flipY ? -1 : 1)}) translate(-50%, -50%)"
        oninput={type}
        onkeydown={key}
        onscroll={(event) => event.currentTarget.scrollTo(0, 0)}
        {@attach focus}></textarea>
    {/key}
  </div>
{/if}

<style>
  textarea {
    padding: 0;
    margin: 0;
    border: 0;
    overflow: hidden;
    resize: none;
    background: transparent;
    color: transparent;
    caret-color: var(--accent);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    unicode-bidi: plaintext;
    outline-style: solid;
    outline-color: var(--accent);
  }

  textarea::selection {
    color: transparent;
    background: color-mix(in srgb, var(--accent) 35%, transparent);
  }
</style>
