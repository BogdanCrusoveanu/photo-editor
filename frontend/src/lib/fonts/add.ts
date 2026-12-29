// Adding font files that the user chose or dropped, and telling how it went.

import { pickFiles } from '#lib/intake/pick.ts';
import { toasts } from '#lib/ui/toasts.svelte.ts';
import { ownFonts } from './own.svelte.ts';

export const FONT_RULE = 'Only add fonts you are allowed to use.';

/** Also the kinds that are refused with advice, so that a dropped one gets it. */
export const isFontFile = (file: File) =>
  file.type.startsWith('font/') || /\.(ttf|otf|ttc|woff2?)$/i.test(file.name);

export const chooseFonts = () => pickFiles({ accept: '.ttf,.otf' });

export async function addFonts(files: readonly File[]) {
  if (files.length === 0) return;
  const { added, problems } = await ownFonts.add(files);
  for (const { file, message } of problems) toasts.show(`${file}: ${message}`);
  if (added.length > 0) toasts.show(`Added ${added.join(', ')}.`);
}
