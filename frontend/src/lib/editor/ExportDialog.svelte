<script lang="ts">
  // Download the design as a picture, or copy it.

  import { untrack } from 'svelte';
  import type { DesignDoc } from '#lib/doc/types.ts';
  import Button from '#lib/ui/Button.svelte';
  import Dialog from '#lib/ui/Dialog.svelte';
  import NumberField from '#lib/ui/NumberField.svelte';
  import Select from '#lib/ui/Select.svelte';
  import Slider from '#lib/ui/Slider.svelte';
  import TextField from '#lib/ui/TextField.svelte';
  import { toasts } from '#lib/ui/toasts.svelte.ts';
  import { ExportError } from './export/errors.ts';
  import { fileName } from './export/fileName.ts';
  import {
    canWriteWebp,
    copyImage,
    download,
    exportImage,
    FORMATS,
    type Format
  } from './export/image.ts';
  import { fits, outputSize, smallerWidth, widthLimits } from './export/size.ts';

  type Props = {
    open: boolean;
    doc: DesignDoc;
    /** The name of the design. */
    name: string;
    /** Photos are still on their way, so the design is not complete. */
    busy: boolean;
  };

  let { open = $bindable(), doc, name, busy }: Props = $props();

  type Size = '1' | '2' | '3' | 'width';

  let format = $state<Format>('png');
  let size = $state<Size>('1');
  let exactWidth = $state(1);
  let quality = $state(90);
  let file = $state('');
  let working = $state<'download' | 'copy' | null>(null);
  let failure = $state.raw<ExportError | null>(null);
  /** Another number whenever the dialog opens or closes, which makes what is under way stale. */
  let session = 0;

  const webp = typeof document !== 'undefined' && canWriteWebp();
  const formats = Object.entries(FORMATS).map(([value, { label }]) => ({
    value: value as Format,
    label,
    disabled: value === 'webp' && !webp
  }));

  $effect.pre(() => {
    const opened = open;
    untrack(() => {
      session++;
      working = null;
      failure = null;
      if (!opened) return;
      file = fileName(name);
      exactWidth = Math.min(doc.width, widthLimits(doc).max);
      // The design may have grown since this size was chosen.
      if (size !== 'width' && !fits(doc, Number(size))) size = '1';
    });
  });

  const sizes = $derived([
    ...(['1', '2', '3'] as const).map((value) => ({
      value,
      label: `${value}×`,
      disabled: !fits(doc, Number(value))
    })),
    { value: 'width' as const, label: 'Exact width' }
  ]);
  const limits = $derived(widthLimits(doc));
  const scale = $derived(size === 'width' ? exactWidth / doc.width : Number(size));
  const pixels = $derived(outputSize(doc, scale));
  const emptyFrames = $derived(
    doc.items.filter((item) => item.visible && item.kind === 'photo' && !item.content).length
  );

  /** Runs one of the two actions, and says why if it does not work. */
  async function run(action: 'download' | 'copy') {
    const started = session;
    const { label, extension } = FORMATS[format];
    // As they are now: the fields can change while this waits.
    const target = `${fileName(file)}.${extension}`;
    const options = { format, scale, quality };
    working = action;
    failure = null;
    try {
      if (action === 'copy') {
        await copyImage(doc, scale);
        // Also after the dialog was closed: the clipboard has changed all the same.
        toasts.show('Image copied');
      } else {
        const blob = await exportImage(doc, options);
        // Closed meanwhile: nothing was asked for any more.
        if (started !== session) return;
        download(blob, target);
        toasts.show(`${label} downloaded`);
        open = false;
      }
    } catch (error) {
      if (!(error instanceof ExportError)) console.error(error);
      if (started !== session) return;
      failure =
        error instanceof ExportError
          ? error
          : new ExportError('The image could not be made. Try a smaller size.', true);
    }
    // What a later opening of the dialog is doing is not for this one to end.
    if (started === session) working = null;
  }

  function useSmaller() {
    exactWidth = smallerWidth(doc, pixels.width);
    size = 'width';
    failure = null;
  }
</script>

<Dialog bind:open title="Export">
  <div class="flex flex-col gap-3">
    <div class="flex flex-wrap gap-3">
      <Select
        label="Format"
        items={formats}
        bind:value={format}
        onchange={() => (failure = null)}
      />
      <Select label="Size" items={sizes} bind:value={size} onchange={() => (failure = null)} />
    </div>
    {#if size === 'width'}
      <NumberField
        label="Width"
        unit="px"
        min={limits.min}
        max={limits.max}
        precision={0}
        bind:value={exactWidth}
        onpreview={() => (failure = null)}
      />
    {/if}
    <p class="tabular-nums" role="status">{pixels.width} × {pixels.height} pixels</p>
    {#if format !== 'png'}
      <Slider label="Quality" min={10} max={100} defaultValue={90} bind:value={quality} />
    {/if}
    {#if format === 'jpeg'}
      <p class="text-muted">JPEG has no transparency. Transparent areas will be white.</p>
    {/if}
    <TextField label="File name" bind:value={file} hint="Saved as .{FORMATS[format].extension}" />
    {#if emptyFrames > 0}
      <p class="text-muted">
        {emptyFrames === 1 ? 'An empty frame' : `${emptyFrames} empty frames`} will show as grey.
      </p>
    {/if}
    {#if busy}
      <p class="text-muted" role="status">Your photos are still being added. Wait a moment.</p>
    {/if}
    <div role="alert">
      {#if failure}
        <p class="text-danger">{failure.message}</p>
        {#if failure.tooLarge && smallerWidth(doc, pixels.width) < pixels.width}
          <Button class="mt-2" onclick={useSmaller}>
            Use {smallerWidth(doc, pixels.width)} px width
          </Button>
        {/if}
      {/if}
    </div>
  </div>
  {#snippet actions()}
    <Button
      loading={working === 'copy'}
      disabled={busy || working !== null}
      onclick={() => run('copy')}
    >
      Copy image
    </Button>
    <Button
      variant="primary"
      loading={working === 'download'}
      disabled={busy || working !== null}
      onclick={() => run('download')}
    >
      Download {FORMATS[format].label}
    </Button>
  {/snippet}
</Dialog>
