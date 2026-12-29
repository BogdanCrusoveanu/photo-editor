// The edits of how photos look: adjustments, border and shadow.

import { itemsOf, round, updateItems } from './ops.ts';
import type { DesignDoc, PhotoItem, Shadow } from './types.ts';

export type Adjust = PhotoItem['adjust'];
/** What "Copy look" takes. */
export type Look = Pick<PhotoItem, 'adjust' | 'stroke' | 'shadow'>;

export const ORIGINAL: Adjust = { brightness: 0, contrast: 0, saturation: 0, warmth: 0 };

export const PRESETS: readonly { label: string; adjust: Adjust }[] = [
  { label: 'Original', adjust: ORIGINAL },
  { label: 'Bright', adjust: { ...ORIGINAL, brightness: 15, contrast: 5, saturation: 5 } },
  { label: 'Warm', adjust: { ...ORIGINAL, warmth: 35, saturation: 5 } },
  { label: 'Cool', adjust: { ...ORIGINAL, warmth: -35 } },
  { label: 'Black and white', adjust: { ...ORIGINAL, saturation: -100, contrast: 10 } },
  { label: 'Strong', adjust: { ...ORIGINAL, contrast: 25, saturation: 30 } }
];

/** Gives the photos among the items new values, and leaves the other values as they are. */
export function setAdjust(doc: DesignDoc, ids: readonly string[], values: Partial<Adjust>) {
  return updateItems(doc, ids, (item) => {
    if (item.kind !== 'photo') return {};
    const adjust = { ...item.adjust, ...values };
    const same = (Object.keys(adjust) as (keyof Adjust)[]).every(
      (key) => adjust[key] === item.adjust[key]
    );
    return same ? {} : { adjust };
  });
}

export const lookOf = ({ adjust, stroke, shadow }: PhotoItem): Look => ({
  adjust,
  stroke,
  shadow
});

/** Gives the photos among the items this look. */
export const applyLook = (doc: DesignDoc, ids: readonly string[], look: Look) =>
  updateItems(doc, ids, (item) => (item.kind === 'photo' ? { ...look } : {}));

export const photosOf = (doc: DesignDoc, ids: readonly string[]) =>
  itemsOf(doc, ids).filter((item) => item.kind === 'photo');

// A shadow is stored as x and y and a colour with its opacity, and set as distance, angle and opacity.
// The angle reads as that of a gradient: 0 up, 90 to the right.

export type ShadowSettings = {
  distance: number;
  angle: number;
  blur: number;
  color: string; // '#rrggbb'
  opacity: number; // 0..1
};

const DEFAULT_ANGLE = 135;

/** A new shadow, in proportion to the design. */
export function defaultShadow({ width, height }: DesignDoc): Shadow {
  const side = Math.min(width, height);
  return toShadow({
    distance: Math.round(side / 60),
    angle: DEFAULT_ANGLE,
    blur: Math.round(side / 40),
    color: '#000000',
    opacity: 0.45
  });
}

export function toShadow({ distance, angle, blur, color, opacity }: ShadowSettings): Shadow {
  const radians = (angle * Math.PI) / 180;
  const alpha = Math.round(Math.min(1, Math.max(0, opacity)) * 255);
  return {
    // Adding 0 turns -0 into 0.
    x: round(Math.sin(radians) * distance) + 0,
    y: round(-Math.cos(radians) * distance) + 0,
    blur,
    color: color.slice(0, 7) + alpha.toString(16).padStart(2, '0')
  };
}

/** Without a distance there is no angle to read, so it is the usual one. */
export function fromShadow({ x, y, blur, color }: Shadow): ShadowSettings {
  const distance = Math.hypot(x, y);
  const degrees = (Math.atan2(x, -y) * 180) / Math.PI;
  return {
    distance: Math.round(distance * 10) / 10,
    angle: distance === 0 ? DEFAULT_ANGLE : (Math.round(degrees) + 360) % 360,
    blur,
    color: color.slice(0, 7),
    opacity: color.length === 9 ? parseInt(color.slice(7), 16) / 255 : 1
  };
}

/**
 * Changes some settings of every shadow among the items, and keeps the others of each. `angles`
 * remembers the angle of each while its distance is 0, which the design cannot hold.
 */
export function changeShadows(
  doc: DesignDoc,
  ids: readonly string[],
  values: Partial<ShadowSettings>,
  angles: Map<string, number>
) {
  return updateItems(doc, ids, (item) => {
    if (!item.shadow) return {};
    const settings = fromShadow(item.shadow);
    if (settings.distance > 0) angles.set(item.id, settings.angle);
    else settings.angle = angles.get(item.id) ?? settings.angle;
    return { shadow: toShadow({ ...settings, ...values }) };
  });
}
