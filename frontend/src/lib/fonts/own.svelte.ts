// The fonts that the user added: listed by the server, and registered with the browser.

import { ApiError, del, get, upload } from '#lib/api/client.ts';
import type { Font } from '#lib/api/generated/Font.ts';
import type { FontList } from '#lib/api/generated/FontList.ts';
import { ownFontsOf, useOwnFonts, type FontInfo } from './catalog.ts';

export const MAX_FONT_BYTES = 10 * 1024 * 1024;

const pathOf = (id: string) => `/api/fonts/${encodeURIComponent(id)}`;

/** Why a file was not added, in a sentence for the user. */
export type Problem = { file: string; message: string };

/** `added` holds the families that got a file since the list was last seen. */
type Listener = (added: ReadonlySet<string>) => void;

let files = $state.raw<Font[]>([]);
const fonts = $derived(ownFontsOf(files));
/** Whether the server has been asked, and whether it has answered with the list. */
let ready = $state(false);
let listed = $state(false);

// Neither is shown anywhere, so they do not have to be reactive.
// eslint-disable-next-line svelte/prefer-svelte-reactivity
const listeners = new Set<Listener>();
/** The registered faces, by the id of their file. */
// eslint-disable-next-line svelte/prefer-svelte-reactivity
const faces = new Map<string, FontFace>();
let pending: Promise<void> | null = null;
/** Only the answer to the latest question counts. */
let asked = 0;

useOwnFonts(() => fonts);

// Chromium and Firefox take the family as it is written: in Chromium, quotes around it would become
// part of the name.
const faceOf = (font: Font, source: string | ArrayBuffer) =>
  new FontFace(`own:${font.family}`, source, {
    weight:
      font.weightMin === font.weightMax
        ? `${font.weightMin}`
        : `${font.weightMin} ${font.weightMax}`,
    style: font.italic ? 'italic' : 'normal'
  });

/** Takes over a list, and tells the listeners if it is another one. */
function show(next: Font[]) {
  const before = new Set(files.map((font) => font.id));
  const same = next.length === files.length && next.every((font) => before.has(font.id));
  // The first list is not news: its fonts were there when the designs were made.
  const added = new Set(
    listed ? next.filter((font) => !before.has(font.id)).map((font) => font.family) : []
  );

  if (typeof document !== 'undefined') {
    const kept = new Set(next.map((font) => font.id));
    for (const [id, face] of faces) {
      if (kept.has(id)) continue;
      document.fonts.delete(face);
      faces.delete(id);
    }
    for (const font of next) {
      if (faces.has(font.id)) continue;
      // The browser fetches the file only when something is drawn with it.
      const face = faceOf(font, `url(${pathOf(font.id)}/file)`);
      document.fonts.add(face);
      faces.set(font.id, face);
    }
  }
  files = next;
  if (!same) for (const listener of listeners) listener(added);
}

/** Asks for the list again. A failure keeps what is there. */
function refresh(): Promise<void> {
  const question = ++asked;
  const answer = (async () => {
    let items: Font[] | null = null;
    try {
      ({ items } = await get<FontList>('/api/fonts'));
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
    }
    if (question !== asked) return pending ?? undefined;
    pending = null;
    if (items) {
      show(items);
      listed = true;
    }
    ready = true;
  })();
  pending = answer;
  return answer;
}

/** Whether the browser can draw with these bytes. Only asked for what claims to be a font. */
async function refusedByBrowser(file: File): Promise<boolean> {
  if (typeof document === 'undefined') return false;
  const bytes = await file.arrayBuffer();
  const start = bytes.byteLength >= 4 ? new DataView(bytes).getUint32(0) : 0;
  // TrueType, "true" and "OTTO". The server says what is wrong with anything else.
  if (![0x00010000, 0x74727565, 0x4f54544f].includes(start)) return false;
  try {
    await new FontFace('own:check', bytes).load();
    return false;
  } catch {
    return true;
  }
}

async function send(file: File): Promise<Font | string> {
  if (file.size > MAX_FONT_BYTES) return 'This font is larger than 10 MB. Choose a smaller one.';
  // Before it is sent, so that a broken file does not take the place of a good one.
  if (await refusedByBrowser(file)) return 'The browser cannot use this font. Use another file.';
  const form = new FormData();
  form.append('file', file);
  try {
    return await upload<Font>('/api/fonts', form);
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    return error.message;
  }
}

export const ownFonts = {
  /** The files, as the server lists them. */
  get files(): Font[] {
    return files;
  },
  /** One for each family. */
  get fonts(): FontInfo[] {
    return fonts;
  },
  get ready(): boolean {
    return ready;
  },
  get listed(): boolean {
    return listed;
  },
  refresh,
  /** Resolves once the list is here, or cannot be had. */
  ensure(): Promise<void> {
    if (listed) return Promise.resolve();
    return pending ?? refresh();
  },
  onchange(listener: Listener): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  /** One after the other, and the list once at the end, so that a family arrives together. */
  async add(chosen: readonly File[]): Promise<{ added: string[]; problems: Problem[] }> {
    await this.ensure();
    // eslint-disable-next-line svelte/prefer-svelte-reactivity
    const added = new Set<string>();
    const problems: Problem[] = [];
    for (const file of chosen) {
      const result = await send(file);
      if (typeof result === 'string') problems.push({ file: file.name, message: result });
      else added.add(result.family);
    }
    if (added.size > 0) await refresh();
    return { added: [...added], problems };
  },
  /** Removes all files of a family. */
  async remove(family: string): Promise<void> {
    try {
      for (const { id } of files.filter((font) => font.family === family)) {
        try {
          await del(pathOf(id));
        } catch (error) {
          // Already deleted, in another tab.
          if (!(error instanceof ApiError && error.code === 'NOT_FOUND')) throw error;
        }
      }
    } finally {
      await refresh();
    }
  },
  /** Forgets everything, for the next user. */
  reset() {
    asked++;
    pending = null;
    show([]);
    ready = false;
    listed = false;
  }
};
