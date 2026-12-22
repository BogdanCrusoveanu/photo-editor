// The design document, as in `document-model.md § Types`. `schema.ts` checks the same shape at runtime.

export const DOC_VERSION = 1;

export type ShapeSpec =
  | { kind: 'rect'; radius: number } // 0..1, share of half the shorter side
  | { kind: 'ellipse' }
  | { kind: 'polygon'; sides: number } // 3..12
  | { kind: 'star'; points: number; inner: number } // 3..12, 0.1..0.9
  | { kind: 'heart' };

export type Fill =
  | { kind: 'none' } // transparent
  | { kind: 'solid'; color: string } // '#rrggbb' or '#rrggbbaa'
  | { kind: 'linear'; angle: number; from: string; to: string };

export type Stroke = { width: number; color: string }; // drawn inside the edge
export type Shadow = { x: number; y: number; blur: number; color: string };
export type Lock = 'none' | 'position' | 'all';

interface ItemBase {
  id: string;
  name: string;
  x: number; // x and y are the CENTRE of the item, in design pixels
  y: number;
  w: number; // size before rotation, at least 4
  h: number;
  rotation: number; // degrees clockwise, -180 < r <= 180
  opacity: number; // 0..1
  visible: boolean;
  lock: Lock;
  flipX: boolean;
  flipY: boolean;
  groupId: string | null;
}

export interface PhotoItem extends ItemBase {
  kind: 'photo';
  shape: ShapeSpec;
  content: {
    assetId: string;
    fit: 'cover' | 'contain';
    zoom: number;
    panX: number;
    panY: number;
  } | null; // null = empty frame
  adjust: { brightness: number; contrast: number; saturation: number; warmth: number }; // each -100..100
  stroke: Stroke | null;
  shadow: Shadow | null;
  cell: string | null; // collage cell id
}

export interface ShapeItem extends ItemBase {
  kind: 'shape';
  shape: ShapeSpec;
  fill: Fill;
  stroke: Stroke | null;
  shadow: Shadow | null;
}

export interface TextItem extends ItemBase {
  kind: 'text';
  text: string;
  font: { source: 'builtin' | 'own'; family: string }; // by name, so adding a deleted font again repairs the design
  size: number; // pixels, 4..2000
  weight: number; // thickness, 100..900
  italic: boolean;
  align: 'left' | 'center' | 'right';
  lineHeight: number;
  color: string;
  stroke: Stroke | null; // outline around the letters, drawn behind them
  shadow: Shadow | null;
}

export type Item = PhotoItem | ShapeItem | TextItem;

export interface DesignDoc {
  version: 1;
  width: number; // design pixels, 16..8000
  height: number;
  dpi: number; // only for cm, mm, inch and export metadata
  shape: ShapeSpec; // everything is clipped to it
  lockRatio: boolean; // true for square and circle
  background: Fill;
  collage: { layoutId: string; gap: number; padding: number } | null;
  items: Item[]; // index 0 is at the back
}
