// What counts as a photo that can be uploaded, see `api.md § Limits`.

export const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
export const MAX_PHOTO_BYTES = 25 * 1024 * 1024;

/** Why the file cannot be uploaded, or `null` if it can. */
export function checkPhoto(file: File): string | null {
  // Some systems do not know the type of a file, and then only its name tells.
  const known = file.type
    ? PHOTO_TYPES.includes(file.type)
    : /\.(jpe?g|png|webp)$/i.test(file.name);
  if (!known) return 'This file is not a JPEG, PNG or WebP photo. Choose one of those.';
  if (file.size === 0) return 'This file is empty. Choose another one.';
  if (file.size > MAX_PHOTO_BYTES) return 'This photo is larger than 25 MB. Choose a smaller one.';
  return null;
}

/** Such as "Pasted photo 2026-12-22 10.15", in local time. */
export function pastedName(date: Date): string {
  const two = (value: number) => String(value).padStart(2, '0');
  const day = `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
  return `Pasted photo ${day} ${two(date.getHours())}.${two(date.getMinutes())}`;
}

/**
 * Gives a pasted picture a name if it has none of its own: browsers call every one "image.png".
 * A file that was copied from a folder keeps its name.
 */
export function namePasted(file: Blob, date = new Date()): File {
  if (file instanceof File && file.name && !/^image\.\w+$/i.test(file.name)) return file;
  // The server takes the ending off a file name, and without one it would cut at "10.15".
  const ending = file.type.split('/')[1]?.replace('jpeg', 'jpg') || 'png';
  return new File([file], `${pastedName(date)}.${ending}`, { type: file.type });
}
