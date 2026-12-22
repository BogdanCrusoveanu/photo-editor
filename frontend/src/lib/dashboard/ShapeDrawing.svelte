<script lang="ts">
  // Stands in for a design that has no picture yet: its shape, in its proportions.

  import { shapeSchema } from '#lib/doc/schema.ts';
  import { tracePath, type PathContext } from '#lib/doc/shapes.ts';
  import type { ShapeSpec } from '#lib/doc/types.ts';

  type Props = {
    shape: unknown;
    width: number;
    height: number;
    /** The colour inside, or `null` for transparent. Without it the drawing is plain grey. */
    fill?: string | null;
  };

  let { shape, width, height, fill }: Props = $props();

  const pattern = $props.id();
  /** The side of one square of the transparent pattern, in the units of the drawing. */
  const square = $derived(Math.max(width, height) / 32);
  /** Whether what is behind shows through: no colour, or `#rrggbbaa`. */
  const seeThrough = $derived(fill === null || fill?.length === 9);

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

{#snippet outline()}
  {#if spec.kind === 'rect'}
    <rect {width} {height} rx={(spec.radius * Math.min(width, height)) / 2} />
  {:else if spec.kind === 'ellipse'}
    <ellipse cx={width / 2} cy={height / 2} rx={width / 2} ry={height / 2} />
  {:else}
    <path d={path(spec, width, height)} />
  {/if}
{/snippet}

<!-- The shape touches the edges, so half of its outline lies outside the box. -->
<svg
  viewBox="0 0 {width} {height}"
  class="size-full overflow-visible fill-border-strong"
  aria-hidden="true"
>
  {#if seeThrough}
    <pattern id={pattern} width={square * 2} height={square * 2} patternUnits="userSpaceOnUse">
      <rect width={square * 2} height={square * 2} fill="#fff" />
      <path d="M0 0h{square}v{square * 2}h{square}v{-square}H0z" fill="#ccc" />
    </pattern>
    <g style:fill="url(#{pattern})">{@render outline()}</g>
  {/if}
  <!-- The outline keeps a white shape visible on a light background. -->
  <g
    style:fill={fill === null ? 'none' : fill}
    class={fill === undefined ? null : 'stroke-border-strong *:[vector-effect:non-scaling-stroke]'}
  >
    {@render outline()}
  </g>
</svg>
