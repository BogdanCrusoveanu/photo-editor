// Photos from the clipboard: from a paste event, or read on request for those without Mod+V.

import { namePasted, PHOTO_TYPES } from './files.ts';

export type Pasted = {
  files: File[];
  /** Set when there was a picture that could not be taken. */
  problem: string | null;
};

const NOT_SHARED = 'This site does not share the photo itself. Save it and add the file.';

/** The `src` of the first `<img>` in a piece of HTML. */
function imageSource(html: string): string | null {
  const match = /<img\b[^>]*?\ssrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(html);
  return match ? (match[1] ?? match[2] ?? match[3] ?? null) : null;
}

/** The picture in a `data:` address. Decoded here, because only the API client calls `fetch`. */
function fromDataUrl(url: string): Blob | null {
  const match = /^data:(image\/[\w.+-]+);base64,(.*)$/is.exec(url);
  const [, type, data] = match ?? [];
  if (!type || data === undefined) return null;
  try {
    const bytes = Uint8Array.from(atob(data), (char) => char.charCodeAt(0));
    return new Blob([bytes], { type: type.toLowerCase() });
  } catch {
    return null;
  }
}

/** What to make of copied HTML when there is no file beside it. */
function fromHtml(html: string): Pasted {
  const source = imageSource(html);
  if (source === null) return { files: [], problem: null };
  const picture = fromDataUrl(source);
  return picture
    ? { files: [namePasted(picture)], problem: null }
    : { files: [], problem: NOT_SHARED };
}

function typingInto(target: EventTarget | null): boolean {
  const element = target as HTMLElement | null;
  return !!element && (element.isContentEditable || /^(INPUT|TEXTAREA)$/.test(element.tagName));
}

/**
 * The photos of a paste event. Call `preventDefault` if anything was found. Files of other kinds
 * are returned too, so that the upload can say why it refuses them.
 */
export function readClipboard(event: ClipboardEvent): Pasted {
  const data = event.clipboardData;
  if (!data) return { files: [], problem: null };
  const typing = typingInto(event.target);
  // Office programs copy a picture of the text beside it. In a text field, the text is meant.
  if (typing && data.getData('text/plain')) return { files: [], problem: null };
  const files = Array.from(data.files, (file) => namePasted(file));
  if (files.length > 0) return { files, problem: null };
  // So is text with a picture in it.
  if (typing) return { files: [], problem: null };
  return fromHtml(data.getData('text/html'));
}

/** Whether `readClipboardItems` can work here. */
export function canReadClipboard(): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.clipboard?.read === 'function';
}

/** The photos on the clipboard, for a button. The browser may ask the user first. */
export async function readClipboardItems(): Promise<Pasted> {
  const files: File[] = [];
  let problem: string | null = null;
  try {
    for (const item of await navigator.clipboard.read()) {
      // The type that can be uploaded, if the picture is offered as several.
      const type =
        item.types.find((type) => PHOTO_TYPES.includes(type)) ??
        item.types.find((type) => type.startsWith('image/'));
      if (type) {
        files.push(namePasted(await item.getType(type)));
      } else if (item.types.includes('text/html')) {
        const found = fromHtml(await (await item.getType('text/html')).text());
        files.push(...found.files);
        problem ??= found.problem;
      }
    }
  } catch (error) {
    const refused = error instanceof DOMException && error.name === 'NotAllowedError';
    return {
      files: [],
      problem: refused
        ? 'The browser did not let us read the clipboard. Allow it, or add the file instead.'
        : 'The clipboard could not be read. Add the file instead.'
    };
  }
  if (files.length > 0) return { files, problem: null };
  return { files, problem: problem ?? 'There is no photo to paste. Copy one and try again.' };
}
