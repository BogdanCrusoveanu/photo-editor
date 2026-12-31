// Saving PNGs made in the app, which users find under "My PNGs".

import { ApiError, get, upload, type UploadOptions } from '#lib/api/client.ts';
import type { Asset } from '#lib/api/generated/Asset.ts';
import type { AssetPage } from '#lib/api/generated/AssetPage.ts';
import { NAME_CHARS } from '#lib/doc/names.ts';
import { announce } from './changes.ts';

/** The name with this at its end, short enough for the server. */
function withEnding(name: string, ending: string): string {
  const kept = [...name].slice(0, NAME_CHARS - ending.length).join('');
  return kept.trimEnd() + ending;
}

/** The name of a photo without its background. */
export const cutoutName = (photo: string) => withEnding(photo, ' cutout');

/** "Logo" and "Logo 2" are both a "Logo". */
function parts(name: string) {
  const [, base, number] = /^(.*\S) ([1-9]\d{0,5})$/.exec(name) ?? [];
  return base && number ? { base, number: Number(number) } : { base: name, number: 1 };
}

/** The name with the next number that none of the `taken` names has. */
export function freeName(name: string, taken: readonly string[]): string {
  const used = taken.map((other) => other.toLowerCase());
  const { base, number } = parts(name);
  for (let next = number + 1; ; next++) {
    const free = withEnding(base, ` ${next}`);
    if (!used.includes(free.toLowerCase())) return free;
  }
}

/** A name for the next PNG after the one with this name. */
export async function nextName(name: string): Promise<string> {
  // Without the end of a long name, which makes room for the number.
  const q = [...parts(name).base].slice(0, NAME_CHARS - 7).join('');
  const query = new URLSearchParams({ kind: 'cutout', q, limit: '100' });
  try {
    const { items } = await get<AssetPage>(`/api/assets?${query}`);
    return freeName(
      name,
      items.map((png) => png.name)
    );
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    // Only a suggestion, so a guess will do.
    return freeName(name, []);
  }
}

export type NewCutout = {
  png: Blob;
  name: string;
  /** The photo that it was made from, if it still has the size and place of that. */
  sourceAssetId?: string;
};

export async function saveCutout(cutout: NewCutout, options?: UploadOptions): Promise<Asset> {
  const { png, name, sourceAssetId } = cutout;
  const form = new FormData();
  form.append('file', png, 'cutout.png');
  form.append('kind', 'cutout');
  form.append('name', name);
  if (sourceAssetId) form.append('sourceAssetId', sourceAssetId);
  const saved = await upload<Asset>('/api/assets', form, options);
  announce({ saved });
  return saved;
}
