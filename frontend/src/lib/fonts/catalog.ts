// The fonts there are, and which thickness each one can show. Plain data: no DOM, so that the edits
// of a design can ask it.

import type { Font } from '#lib/api/generated/Font.ts';
import type { TextItem } from '#lib/doc/types.ts';

export type FontRef = TextItem['font'];

/** A variable font has a range, a font made of single files only these. */
export type Weights = { min: number; max: number } | readonly number[];

export type FontInfo = FontRef & {
  /** The name that CSS and the canvas know it by. */
  css: string;
  weights: Weights;
  italic: boolean;
  /** Set when the italic has other thicknesses than the upright letters. */
  italicWeights?: Weights;
};

const builtin = (
  family: string,
  min: number,
  max: number,
  italic = false,
  css = `${family} Variable`
): FontInfo => ({ source: 'builtin', family, css, weights: { min, max }, italic });

/** Their files are imported in `faces.css`. */
export const BUILTIN_FONTS: readonly FontInfo[] = [
  builtin('Inter', 100, 900, true),
  builtin('Montserrat', 100, 900, true),
  builtin('Raleway', 100, 900, true),
  builtin('Nunito', 200, 900, true),
  builtin('Oswald', 200, 700),
  builtin('Playfair Display', 400, 900, true),
  builtin('Lora', 400, 700, true),
  builtin('Roboto Slab', 100, 900),
  builtin('Cinzel', 400, 900),
  builtin('Dancing Script', 400, 700),
  builtin('Caveat', 400, 700),
  builtin('Fredoka', 300, 700),
  builtin('Comfortaa', 300, 700),
  builtin('JetBrains Mono', 100, 800, true)
];

/** Shows a text whose own font is missing. */
export const FALLBACK_FONT = BUILTIN_FONTS[0]!;

/** The steps of the thickness control. */
const WEIGHT_STEP = 10;

/** One range when the files cover it without a gap, otherwise only what some file has. */
function weightsOfFiles(files: readonly Font[]): Weights {
  const sorted = [...files].sort((a, b) => a.weightMin - b.weightMin);
  const min = sorted[0]!.weightMin;
  let max = min;
  const gapless = sorted.every((file) => {
    const joins = file.weightMin <= max + WEIGHT_STEP;
    max = Math.max(max, file.weightMax);
    return joins;
  });
  if (gapless && files.some((file) => file.weightMin < file.weightMax)) return { min, max };

  const weights = new Set<number>();
  for (const { weightMin, weightMax } of sorted) {
    for (let weight = weightMin; weight < weightMax; weight += WEIGHT_STEP) weights.add(weight);
    weights.add(weightMax);
  }
  return [...weights].sort((a, b) => a - b);
}

/** The user's files as fonts: one for each family. A family of italic files only is drawn with them. */
export function ownFontsOf(files: readonly Font[]): FontInfo[] {
  return [...new Set(files.map((file) => file.family))].map((family) => {
    const all = files.filter((file) => file.family === family);
    const upright = all.filter((file) => !file.italic);
    const slanted = all.filter((file) => file.italic);
    const italic = upright.length > 0 && slanted.length > 0;
    return {
      source: 'own',
      family,
      // Never the name of a built-in font.
      css: `own:${family}`,
      weights: weightsOfFiles(upright.length > 0 ? upright : slanted),
      italic,
      ...(italic ? { italicWeights: weightsOfFiles(slanted) } : {})
    };
  });
}

let readOwnFonts = (): readonly FontInfo[] => [];

/** Where the user's fonts are. Read on every question, so that what shows them can follow them. */
export function useOwnFonts(read: () => readonly FontInfo[]) {
  readOwnFonts = read;
}

export const findFont = ({ source, family }: FontRef): FontInfo | undefined =>
  (source === 'own' ? readOwnFonts() : BUILTIN_FONTS).find((font) => font.family === family);

/** The font that draws: the one of the reference, or the fallback. */
export const fontFor = (ref: FontRef) => findFont(ref) ?? FALLBACK_FONT;

/** The thinnest and the boldest that the font has. */
export function weightRange(weights: Weights): { min: number; max: number } {
  if (!('min' in weights)) return { min: Math.min(...weights), max: Math.max(...weights) };
  return weights;
}

/** The thicknesses of the upright or of the italic letters. */
export const weightsOf = (font: FontInfo, italic = false): Weights =>
  (italic && font.italicWeights) || font.weights;

/** The nearest thickness that the font has, so that the browser never has to fake one. */
export function fitWeight(font: FontInfo, weight: number, italic = false): number {
  const weights = weightsOf(font, italic);
  if ('min' in weights) return Math.min(weights.max, Math.max(weights.min, weight));
  return weights.reduce((best, next) =>
    Math.abs(next - weight) < Math.abs(best - weight) ? next : best
  );
}

export const regularWeight = (font: FontInfo, italic = false) => fitWeight(font, 400, italic);
export const boldWeight = (font: FontInfo, italic = false) => fitWeight(font, 700, italic);

/** Whether the font can show a text bolder than usual. */
export const hasBold = (font: FontInfo, italic = false) =>
  boldWeight(font, italic) > regularWeight(font, italic);

export const isBold = (font: FontInfo, weight: number, italic = false) =>
  hasBold(font, italic) &&
  fitWeight(font, weight, italic) >= Math.min(600, boldWeight(font, italic));
