// A photo of a design on its way to the PNG creator and back.

import { ApiError, get, getImage, patch } from '#lib/api/client.ts';
import type { Asset } from '#lib/api/generated/Asset.ts';
import { compose } from '#lib/cutout/compose.ts';
import { openAs, openImage, toPng, type Opened } from '#lib/cutout/files.ts';
import { maskOf } from '#lib/cutout/finish.ts';
import { CutoutSession } from '#lib/cutout/session.svelte.ts';
import { MAX_PHOTO_BYTES } from '#lib/intake/files.ts';
import { announce } from '#lib/library/changes.ts';
import { cutoutName, saveCutout } from '#lib/library/cutouts.ts';
import { ExportError } from './export/errors.ts';
import { openDesign } from './open.ts';
import { assetUrl } from './render/imageCache.ts';

/** What the editor has to swap once it is open again. */
export type EditedPhoto = { designId: string; itemId: string; from: string; to: Asset };

let edited: EditedPhoto | null = null;

/** Leaves a photo for the editor, which is about to open this design. */
export function handOver(photo: EditedPhoto) {
  edited = photo;
}

/** The photo that was left for this design, once. One for another design is dropped. */
export function takeEdited(designId: string): EditedPhoto | null {
  const photo = edited;
  edited = null;
  return photo?.designId === designId ? photo : null;
}

/** Why the photo cannot be edited, in words for the user. */
export class EditError extends Error {
  constructor(
    message: string,
    readonly retryable: boolean
  ) {
    super(message);
  }
}

export type Editing = {
  session: CutoutSession;
  opened: Opened;
  designId: string;
  itemId: string;
  /** What the design shows now. */
  from: string;
  /** The name of that, if it is a cutout, which can be changed. */
  savedName: string | null;
  /** The photo that the picture is made from. */
  source: Asset;
};

async function openAsset(id: string) {
  const path = `/api/assets/${encodeURIComponent(id)}`;
  const [asset, file] = await Promise.all([get<Asset>(path), getImage(assetUrl(id))]);
  return { asset, file: new File([file], asset.name, { type: file.type }) };
}

/** The original of a cutout, or `null` if it was deleted. */
async function openOriginal({ sourceAssetId }: Asset) {
  if (!sourceAssetId) return null;
  try {
    return await openAsset(sourceAssetId);
  } catch (error) {
    if (error instanceof ApiError && error.code === 'NOT_FOUND') return null;
    throw error;
  }
}

type OpenedPhoto = Pick<Editing, 'session' | 'opened' | 'source'> & { asset: Asset };

/**
 * Opens a photo or PNG. A cutout is opened as its original with the same parts taken away, so that
 * these can be brought back.
 */
export async function openForEdit(id: string): Promise<OpenedPhoto> {
  const { asset, file } = await openAsset(id);
  const name = asset.kind === 'cutout' ? asset.name : cutoutName(asset.name);
  const original = await openOriginal(asset);
  if (original) {
    const opened = await openImage(original.file);
    const cutout = await openAs(file, opened.pixels);
    const mask = cutout && maskOf(opened.pixels, cutout);
    if (mask) {
      const session = new CutoutSession(opened.pixels, name, mask);
      return { asset, session, opened, source: original.asset };
    }
  }
  const opened = await openImage(file);
  return { asset, session: new CutoutSession(opened.pixels, name), opened, source: asset };
}

/** Opens a photo of a saved design. */
export async function openPhoto(designId: string, itemId: string): Promise<Editing> {
  const design = await openDesign(designId);
  if (design.state === 'notFound') throw new EditError('The design was not found.', false);
  if (design.state === 'newer') {
    throw new EditError('This design was made with a newer version. Reload the page.', false);
  }
  if (design.state === 'failed') throw new EditError(design.message, true);
  const item = design.doc.items.find(({ id }) => id === itemId);
  if (item?.kind !== 'photo' || !item.content) {
    throw new EditError('The photo is no longer in the design.', false);
  }

  const from = item.content.assetId;
  try {
    const { asset, session, opened, source } = await openForEdit(from);
    const savedName = asset.kind === 'cutout' ? asset.name : null;
    return { designId, itemId, from, savedName, session, opened, source };
  } catch (error) {
    if (!(error instanceof ApiError)) console.error(error);
    throw new EditError(error instanceof Error ? error.message : 'Try again.', true);
  }
}

/**
 * Saves the picture as a new cutout and leaves it for the editor. If only the name is another one, the
 * cutout that is there gets it. Throws the reason of `signal` once that is aborted, and then leaves
 * nothing.
 */
export async function applyEdit(
  { session, designId, itemId, from, savedName, source }: Editing,
  signal: AbortSignal
) {
  session.commit();
  if (!session.canUndo) {
    const name = session.name.trim();
    if (savedName !== null && name && name !== savedName) {
      const renamed = await patch<Asset>(`/api/assets/${encodeURIComponent(from)}`, { name });
      announce({ renamed });
      signal.throwIfAborted();
    }
    return;
  }
  let to = source;
  if (session.isCut) {
    const picture = compose(session.input);
    if (!picture) {
      throw new ExportError('There is nothing left of the photo: every pixel is transparent.');
    }
    const png = await toPng(picture, MAX_PHOTO_BYTES);
    signal.throwIfAborted();
    const name = session.name.trim() || cutoutName(source.name);
    try {
      to = await saveCutout({ png, name, sourceAssetId: source.id }, { signal });
    } finally {
      signal.throwIfAborted();
    }
  }
  if (to.id !== from) handOver({ designId, itemId, from, to });
}
