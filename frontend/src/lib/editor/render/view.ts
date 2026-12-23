// Zoom and pan: `x` and `y` are where the design's top left corner is on the stage, in CSS pixels.

export type View = { zoom: number; x: number; y: number };
export type Size = { width: number; height: number };

export const MIN_ZOOM = 0.05;
export const MAX_ZOOM = 16;
export const FIT_MARGIN = 48;
/** How much of the design stays on screen, on each axis, in CSS pixels. */
const KEPT = 64;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export const clampZoom = (zoom: number) => clamp(zoom, MIN_ZOOM, MAX_ZOOM);

/** The whole design in the middle, with room around it. */
export function fitView(design: Size, viewport: Size, margin = FIT_MARGIN): View {
  const zoom = clampZoom(
    Math.min(
      (viewport.width - 2 * margin) / design.width,
      (viewport.height - 2 * margin) / design.height
    )
  );
  return {
    zoom,
    x: (viewport.width - design.width * zoom) / 2,
    y: (viewport.height - design.height * zoom) / 2
  };
}

/** A new zoom that leaves what is under `point` where it is. */
export function zoomAt(view: View, point: { x: number; y: number }, zoom: number): View {
  const next = clampZoom(zoom);
  const ratio = next / view.zoom;
  return {
    zoom: next,
    x: point.x - (point.x - view.x) * ratio,
    y: point.y - (point.y - view.y) * ratio
  };
}

/** Moves the design back if it has left the screen. Returns the same view if there is no need. */
export function clampView(view: View, design: Size, viewport: Size): View {
  const axis = (position: number, length: number, room: number) => {
    const kept = Math.min(KEPT, length, room);
    return clamp(position, kept - length, room - kept);
  };
  const zoom = clampZoom(view.zoom);
  const x = axis(view.x, design.width * zoom, viewport.width);
  const y = axis(view.y, design.height * zoom, viewport.height);
  return zoom === view.zoom && x === view.x && y === view.y ? view : { zoom, x, y };
}
