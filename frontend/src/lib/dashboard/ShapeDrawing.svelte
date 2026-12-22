<script lang="ts">
  // Stands in for a design that has no picture yet: its shape, in its proportions.

  import { shapeSchema } from '#lib/doc/schema.ts';
  import { tracePath, type PathContext } from '#lib/doc/shapes.ts';
  import type { ShapeSpec } from '#lib/doc/types.ts';

  let { shape, width, height }: { shape: unknown; width: number; height: number } = $props();

  const spec = $derived<ShapeSpec>(
    shapeSchema.safeParse(shape).data ?? { kind: 'rect', radius: 0 }
  );

  /** The outline of a shape that SVG has no element for. */
  function path(of: ShapeSpec, w: number, h: number): string {
    let d = '';
    const ctx: PathContext = {
      moveTo: (x, y) => (d += `M${x} ${y}`),
      lineTo: (x, y) => (d += `L${x} ${y}`),
      bezierCurveTo: (...points) => (d += `C${points.join(' ')}`),
      closePath: () => (d += 'Z'),
      // Only rectangles and ellipses use these, which are drawn as elements.
      ellipse: () => {},
      arcTo: () => {}
    };
    tracePath(ctx, of, w, h);
    return d;
  }
</script>

<svg viewBox="0 0 {width} {height}" class="size-full fill-border-strong" aria-hidden="true">
  {#if spec.kind === 'rect'}
    <rect {width} {height} rx={(spec.radius * Math.min(width, height)) / 2} />
  {:else if spec.kind === 'ellipse'}
    <ellipse cx={width / 2} cy={height / 2} rx={width / 2} ry={height / 2} />
  {:else}
    <path d={path(spec, width, height)} />
  {/if}
</svg>
