// Handing a finished file over: as a download, or through the clipboard.

import { ExportError } from './errors.ts';

export function download(blob: Blob, name: string) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  // Not at once: some browsers read it only after the click has returned.
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}

/**
 * Puts a PNG on the clipboard. Call it straight from a click: Safari allows the clipboard only
 * then, so it is given the promise of the image.
 */
export async function copyPng(make: () => Promise<Blob>): Promise<void> {
  if (typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write) {
    throw new ExportError('This browser cannot copy images. Download the file instead.');
  }
  let failure: unknown;
  const png = make();
  png.catch((error) => (failure = error));
  try {
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
  } catch (error) {
    // The clipboard says only that it got no image.
    await png.catch(() => {});
    if (failure) throw failure;
    console.error(error);
    throw new ExportError('The browser did not allow copying. Download the file instead.');
  }
}
