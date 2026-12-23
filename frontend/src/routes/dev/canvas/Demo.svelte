<script lang="ts">
  // Every design shape, with a photo in every frame shape, rotated and flipped.

  import { createDoc, createPhoto, createShape } from '#lib/doc/create.ts';
  import type { DesignDoc, Fill, ShapeSpec } from '#lib/doc/types.ts';
  import { stageCount } from '#lib/editor/render/StageController.ts';
  import Button from '#lib/ui/Button.svelte';
  import Pane from './Pane.svelte';

  const shapes: ShapeSpec[] = [
    { kind: 'rect', radius: 0 },
    { kind: 'rect', radius: 0.4 },
    { kind: 'ellipse' },
    { kind: 'polygon', sides: 6 },
    { kind: 'star', points: 5, inner: 0.5 },
    { kind: 'heart' }
  ];

  const backgrounds: Fill[] = [
    { kind: 'solid', color: '#fff3d6' },
    { kind: 'none' },
    { kind: 'linear', angle: 135, from: '#bfe3ff', to: '#ffd0e0' }
  ];

  /** A photo that shows which way round it is: an "F" and an arrow to the right. */
  function samplePhoto() {
    const canvas = document.createElement('canvas');
    canvas.width = 600;
    canvas.height = 400;
    const ctx = canvas.getContext('2d')!;
    const sky = ctx.createLinearGradient(0, 0, 600, 400);
    sky.addColorStop(0, '#1d6fd6');
    sky.addColorStop(1, '#2fae66');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, 600, 400);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 220px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('F →', 300, 200);
    return canvas.toDataURL();
  }

  const sample = samplePhoto();
  // `missing` is not there, to show a photo that fails.
  const urlOf = (assetId: string) => (assetId === 'missing' ? '/dev/no-such-photo' : sample);

  const photo = (assetId: string) =>
    ({ assetId, fit: 'cover', zoom: 1, panX: 0, panY: 0 }) as const;

  function design(shape: ShapeSpec, background: Fill): DesignDoc {
    const frames = shapes.map((frame, i) =>
      createPhoto({
        shape: frame,
        content: photo('sample'),
        x: 200 + (i % 3) * 300,
        y: 280 + Math.floor(i / 3) * 300,
        w: 260,
        h: 220,
        rotation: [0, 15, -20, 30, 0, -10][i]!,
        flipX: i % 2 === 1,
        flipY: i === 4,
        stroke: i % 3 === 0 ? { width: 10, color: '#222222' } : null,
        opacity: i === 3 || i === 5 ? 0.6 : 1
      })
    );
    const extras = [
      createPhoto({ x: 200, y: 850, w: 240, h: 180 }),
      createPhoto({ x: 500, y: 850, w: 240, h: 180, content: photo('missing') }),
      createShape({
        x: 800,
        y: 850,
        w: 220,
        h: 180,
        shape: { kind: 'star', points: 6, inner: 0.6 },
        fill: { kind: 'linear', angle: 180, from: '#ffb300', to: '#e5007d' },
        stroke: { width: 12, color: '#3a1d6e' },
        rotation: 25
      })
    ];
    return createDoc({
      width: 1000,
      height: 1000,
      shape,
      background,
      items: [...frames, ...extras]
    });
  }

  const designs = shapes.map((shape, i) => design(shape, backgrounds[i % backgrounds.length]!));

  let open = $state(true);
  let stages = $state<number>();
</script>

<main class="flex flex-col gap-4 p-4">
  <div class="flex items-center gap-3">
    <Button onclick={() => (open = !open)}>{open ? 'Close all' : 'Open all'}</Button>
    <Button onclick={() => (stages = stageCount())}>Count stages</Button>
    <output aria-label="Stages">{stages}</output>
    <span class="text-muted">Wheel moves, Ctrl or Cmd + wheel zooms, middle button drags.</span>
  </div>
  {#if open}
    <div class="grid grid-cols-[repeat(auto-fill,minmax(20rem,1fr))] gap-4">
      {#each designs as doc (doc)}
        <Pane {doc} {urlOf} />
      {/each}
    </div>
  {/if}
</main>
