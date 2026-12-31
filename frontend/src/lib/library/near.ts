// Loads the next page of a list when its end comes into view.

import type { Attachment } from 'svelte/attachments';
import type { PhotoLibrary } from './photos.svelte.ts';

export const loadNear =
  (library: PhotoLibrary, rootMargin = '0px'): Attachment =>
  (node) => {
    // Runs again after each page, so that a list that is still not full loads the next one.
    void library.items;
    // A page that failed waits for the button.
    if (library.loading || library.stale || library.error) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) library.load();
      },
      { rootMargin }
    );
    observer.observe(node);
    return () => observer.disconnect();
  };
