// New documents and items with sensible defaults. Pass what differs.

import {
  DOC_VERSION,
  type DesignDoc,
  type PhotoItem,
  type ShapeItem,
  type TextItem
} from './types.ts';

export type DocOptions = Partial<Omit<DesignDoc, 'version'>>;

/** Without the keys that are `undefined`, so that they do not replace a default. */
function given<T extends object>(options: T): T {
  return Object.fromEntries(
    Object.entries(options).filter(([, value]) => value !== undefined)
  ) as T;
}

export function createDoc(options: DocOptions = {}): DesignDoc {
  const width = options.width ?? 1080;
  const height = options.height ?? 1080;
  const shape = options.shape ?? { kind: 'rect', radius: 0 };
  const boxy = shape.kind === 'rect';
  return {
    version: DOC_VERSION,
    width,
    height,
    dpi: 300,
    shape,
    // A square or a circle keeps one side length.
    lockRatio: (boxy || shape.kind === 'ellipse') && width === height,
    background: boxy ? { kind: 'solid', color: '#ffffff' } : { kind: 'none' },
    collage: null,
    items: [],
    ...given(options)
  };
}

/** What every item starts with. */
function base(name: string, w: number, h: number) {
  return {
    id: crypto.randomUUID(),
    name,
    x: 0,
    y: 0,
    w,
    h,
    rotation: 0,
    opacity: 1,
    visible: true,
    lock: 'none' as const,
    flipX: false,
    flipY: false,
    groupId: null
  };
}

/** Without `content` it is an empty frame. */
export function createPhoto(options: Partial<Omit<PhotoItem, 'kind'>> = {}): PhotoItem {
  return {
    ...base('Photo', 400, 400),
    kind: 'photo',
    shape: { kind: 'rect', radius: 0 },
    content: null,
    adjust: { brightness: 0, contrast: 0, saturation: 0, warmth: 0 },
    stroke: null,
    shadow: null,
    cell: null,
    ...given(options)
  };
}

export function createShape(options: Partial<Omit<ShapeItem, 'kind'>> = {}): ShapeItem {
  return {
    ...base('Shape', 300, 300),
    kind: 'shape',
    shape: { kind: 'rect', radius: 0 },
    fill: { kind: 'solid', color: '#0b63ce' },
    stroke: null,
    shadow: null,
    ...given(options)
  };
}

export function createText(options: Partial<Omit<TextItem, 'kind'>> = {}): TextItem {
  const size = options.size ?? 48;
  const lineHeight = options.lineHeight ?? 1.2;
  return {
    // One line high until the text is laid out.
    ...base('Text', 400, Math.max(4, size * lineHeight)),
    kind: 'text',
    text: 'Text',
    font: { source: 'builtin', family: 'Inter' },
    size,
    weight: 400,
    italic: false,
    align: 'center',
    lineHeight,
    color: '#000000',
    stroke: null,
    shadow: null,
    ...given(options)
  };
}
