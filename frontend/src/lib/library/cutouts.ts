// Saving PNGs made in the app, which users find under "My PNGs".

import { upload, type UploadOptions } from '#lib/api/client.ts';
import type { Asset } from '#lib/api/generated/Asset.ts';
import { NAME_CHARS } from '#lib/doc/names.ts';

const ENDING = ' cutout';

/** The name of a photo without its background, short enough for the server. */
export function cutoutName(photo: string): string {
  const kept = [...photo].slice(0, NAME_CHARS - ENDING.length).join('');
  return kept.trimEnd() + ENDING;
}

export type NewCutout = {
  png: Blob;
  name: string;
  /** The photo that it was made from. */
  sourceAssetId: string;
};

export function saveCutout({ png, name, sourceAssetId }: NewCutout, options?: UploadOptions) {
  const form = new FormData();
  form.append('file', png, 'cutout.png');
  form.append('kind', 'cutout');
  form.append('name', name);
  form.append('sourceAssetId', sourceAssetId);
  return upload<Asset>('/api/assets', form, options);
}
