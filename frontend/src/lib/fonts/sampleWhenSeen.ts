// A sample text in its own font. The browser fetches a font as soon as something on the page asks
// for it, so a long list asks only for those that have come into view.

import type { Attachment } from 'svelte/attachments';
import { cssFont, loadFont, regularWeight, type FontInfo } from './registry.ts';

export const sampleWhenSeen =
  (font: FontInfo, size: number, sample: string): Attachment<HTMLElement> =>
  (node) => {
    const weight = regularWeight(font);
    const css = cssFont({ font, size, weight, italic: false });
    const seen = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      seen.disconnect();
      node.style.font = css;
      void loadFont(font, weight, false, sample);
    });
    // Of the font that was shown here before.
    node.style.font = '';
    seen.observe(node);
    return () => seen.disconnect();
  };
