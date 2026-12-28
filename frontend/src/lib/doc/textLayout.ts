// Breaks a text into the lines of its box. It follows what a `<textarea>` does with
// `white-space: pre-wrap` and `overflow-wrap: anywhere`, so that the caret of the editor is where
// the canvas has the letters.

export type Measure = (text: string) => number;

export type Line = {
  /** Without the spaces at its end, which hang over the edge. */
  text: string;
  width: number;
  /** Whether its paragraph reads from right to left. */
  rtl: boolean;
};

export type Layout = { lines: Line[]; height: number };

type Block = { text: string; w: number; size: number; lineHeight: number };

/** Half a thousandth of a pixel is rounding, not a word that does not fit. */
const SLACK = 0.0005;

const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

/** A line can also break after a hyphen, and beside the characters of Chinese and Japanese. */
const BREAK =
  /(?<=[-‐–—])(?=\p{L})|(?<=[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}])|(?=[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}])/u;

const RTL = /[\p{sc=Arabic}\p{sc=Hebrew}\p{sc=Syriac}\p{sc=Thaana}\p{sc=Nko}]/u;

const isRtl = (paragraph: string) => RTL.test(/\p{L}/u.exec(paragraph)?.[0] ?? '');

const trimmed = (line: string) => line.replace(/ +$/, '');

function wrap(paragraph: string, width: number, measure: Measure): string[] {
  const lines: string[] = [];
  let line = '';
  const fits = (text: string) => measure(trimmed(text)) <= width + SLACK;
  const next = () => {
    lines.push(line);
    line = '';
  };

  for (const run of paragraph.match(/ +|[^ ]+/g) ?? []) {
    // Spaces never go to the next line.
    if (run.startsWith(' ')) {
      line += run;
      continue;
    }
    for (const word of run.split(BREAK)) {
      if (!fits(line + word) && line !== '') next();
      if (fits(line + word)) {
        line += word;
        continue;
      }
      // Longer than a whole line.
      for (const { segment } of graphemes.segment(word)) {
        if (line !== '' && !fits(line + segment)) next();
        line += segment;
      }
    }
  }
  next();
  return lines;
}

/** The lines of the text in a box of this width, and how high they are together. */
export function layoutText(measure: Measure, { text, w, size, lineHeight }: Block): Layout {
  const lines = text.split(/\r\n|\r|\n/).flatMap((paragraph) => {
    const rtl = isRtl(paragraph);
    return wrap(paragraph, w, measure).map((line) => {
      const shown = trimmed(line);
      return { text: shown, width: measure(shown), rtl };
    });
  });
  return { lines, height: lines.length * size * lineHeight };
}
