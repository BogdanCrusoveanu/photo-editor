import { PHOTO_TYPES } from './files.ts';

/** Opens the file picker, from a click or a key. Resolves to an empty list if it is closed. */
export function pickFiles({ multiple = true } = {}): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = PHOTO_TYPES.join(',');
    input.multiple = multiple;
    input.onchange = () => resolve(Array.from(input.files ?? []));
    input.oncancel = () => resolve([]);
    input.click();
  });
}
