/** The most characters in the name of a photo, a design or a layer. The server has the same limit. */
export const NAME_CHARS = 120;

/** The name, cut if it is too long. Counted as the server does, where an emoji is one character. */
export function cutName(name: string): string {
  if (name.length <= NAME_CHARS) return name;
  const chars = [...name];
  return chars.length > NAME_CHARS ? chars.slice(0, NAME_CHARS).join('').trimEnd() : name;
}
