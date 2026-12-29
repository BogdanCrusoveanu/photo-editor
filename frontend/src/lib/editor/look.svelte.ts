// The look that was copied last. It lasts until the page is closed, also for another design.

import type { Look } from '#lib/doc/look.ts';

class CopiedLook {
  current = $state.raw<Look | null>(null);
}

export const copiedLook = new CopiedLook();
