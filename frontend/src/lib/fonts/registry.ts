// The fonts in the browser: what draws a text, and loading it.

import './faces.css';
import { BUILTIN_FONTS, fitWeight, fontFor, type FontInfo, type FontRef } from './catalog.ts';
import { ownFonts } from './own.svelte.ts';

export * from './catalog.ts';

export const listFonts = (): readonly FontInfo[] => [...ownFonts.fonts, ...BUILTIN_FONTS];

/** Loaded with every font, so that accented letters are there before they are typed. */
const SAMPLE = 'aăâîșț';

/** What could not be loaded is drawn with whatever the browser has instead. */
const failed = new Set<string>();
// Another file may answer to the same name now.
ownFonts.onchange(() => failed.clear());

type Styled = { font: FontRef; size: number; weight: number; italic: boolean };

/** The `font` of CSS and of a canvas. Only with a thickness and a style that the font really has. */
export function cssFont({ font, size, weight, italic }: Styled): string {
  const info = fontFor(font);
  const slanted = italic && info.italic;
  const family = info.css.replace(/["\\]/g, '\\$&');
  return `${slanted ? 'italic ' : ''}${fitWeight(info, weight, slanted)} ${size}px "${family}", sans-serif`;
}

/** Without a size, which makes no difference to which file is needed. */
const faceOf = (font: FontRef, weight: number, italic: boolean) =>
  cssFont({ font, weight, italic, size: 16 });

/** There are none in the tests, which run without a browser. */
const faces = () => (typeof document === 'undefined' ? undefined : document.fonts);

/** Whether this text can be drawn now as it will look. */
export function isFontReady(font: FontRef, weight: number, italic: boolean, text = '') {
  // Which of the user's fonts there are has to be known first.
  if (font.source === 'own' && faces() && !ownFonts.ready) return false;
  const face = faceOf(font, weight, italic);
  return failed.has(face) || (faces()?.check(face, SAMPLE + text) ?? true);
}

/** Resolves when the files that this text needs are there, or cannot be had. */
export async function loadFont(font: FontRef, weight: number, italic: boolean, text = '') {
  if (font.source === 'own' && faces()) await ownFonts.ensure();
  const face = faceOf(font, weight, italic);
  try {
    await faces()?.load(face, SAMPLE + text);
  } catch {
    failed.add(face);
  }
}

/** For everything that draws a whole design, such as export. */
export async function loadFontsOf(items: readonly ({ kind: string } | (Styled & Text))[]) {
  const texts = items.filter((item): item is Styled & Text => item.kind === 'text');
  await Promise.all(
    texts.map(({ font, weight, italic, text }) => loadFont(font, weight, italic, text))
  );
}

type Text = { kind: 'text'; text: string };
