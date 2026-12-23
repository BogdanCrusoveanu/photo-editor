// Fetching the design that the editor is to show.

import { ApiError, get, patch } from '#lib/api/client.ts';
import type { Design } from '#lib/api/generated/Design.ts';
import type { DesignSummary } from '#lib/api/generated/DesignSummary.ts';
import { DocError, NewerDocError, parseDoc } from '#lib/doc/schema.ts';
import type { DesignDoc } from '#lib/doc/types.ts';

export type Opened =
  | { state: 'ready'; design: Design; doc: DesignDoc }
  | { state: 'notFound' }
  /** Saved by a newer version of the app than the one in this tab. */
  | { state: 'newer' }
  | { state: 'failed'; message: string };

export const designPath = (id: string) => `/api/designs/${encodeURIComponent(id)}`;

export async function openDesign(id: string): Promise<Opened> {
  try {
    const design = await get<Design>(designPath(id));
    return { state: 'ready', design, doc: parseDoc(design.doc) };
  } catch (error) {
    if (error instanceof NewerDocError) return { state: 'newer' };
    if (error instanceof DocError) {
      return { state: 'failed', message: 'The saved design is damaged.' };
    }
    if (!(error instanceof ApiError)) throw error;
    if (error.code === 'NOT_FOUND') return { state: 'notFound' };
    return { state: 'failed', message: error.message };
  }
}

/**
 * Renames one design. The new name is shown at once, and calls go one at a time, so that the name
 * asked for last is the one that stays. Only its failure is reported.
 */
export function renamer(
  id: string,
  saved: string,
  show: (name: string) => void,
  report: (message: string) => void
) {
  let latest = saved;
  let queue = Promise.resolve();
  return (name: string) => {
    latest = name;
    show(name);
    const send = async () => {
      // Replaced while it waited.
      if (name !== latest) return;
      try {
        await patch<DesignSummary>(designPath(id), { name });
        saved = name;
      } catch (error) {
        if (!(error instanceof ApiError)) throw error;
        if (name !== latest) return;
        latest = saved;
        show(saved);
        report(error.message);
      }
    };
    return (queue = queue.then(send, send));
  };
}
