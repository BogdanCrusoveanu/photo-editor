// A PNG on its way from "My PNGs" into a design, which the editor adds once it is open.

import type { Asset } from '#lib/api/generated/Asset.ts';

let waiting: { designId: string; png: Asset } | null = null;

export function leavePng(designId: string, png: Asset) {
  waiting = { designId, png };
}

/** The PNG that was left for this design, once. One for another design is dropped. */
export function takePng(designId: string): Asset | null {
  const left = waiting;
  waiting = null;
  return left?.designId === designId ? left.png : null;
}
