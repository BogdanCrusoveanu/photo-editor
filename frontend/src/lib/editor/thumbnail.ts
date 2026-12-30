// The picture of a design on the dashboard, see `editor-engine.md § Thumbnails`. It is made and sent
// on the side: nothing waits for it, and the user never hears of a failure.

import { sentPictures } from '#lib/dashboard/pictures.ts';
import type { DesignDoc } from '#lib/doc/types.ts';
import { designPath } from './open.ts';
import { renderDoc } from './render/renderDoc.ts';

/** The longest side of the picture. */
const SIDE = 512;
/** A picture of this side fits the limit of the server whatever it shows. */
const SMALL_SIDE = 384;
/** The most that the server takes. */
const MOST_BYTES = 1024 * 1024;
/** At least this long from one picture to the next. */
const GAP_MS = 30_000;
/** A browser that is never idle makes the picture anyway. */
const BUSY_MS = 5000;

async function draw(doc: DesignDoc, side: number): Promise<Blob> {
  const canvas = await renderDoc(doc, side / Math.max(doc.width, doc.height));
  try {
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/png'));
    if (!blob) throw new Error('The browser made no picture.');
    return blob;
  } finally {
    canvas.width = canvas.height = 0;
  }
}

/** Returns what calls it off. Safari cannot say when it is idle. */
function whenIdle(run: () => void): () => void {
  if (typeof requestIdleCallback === 'function') {
    const handle = requestIdleCallback(run, { timeout: BUSY_MS });
    return () => cancelIdleCallback(handle);
  }
  const timer = setTimeout(run, 200);
  return () => clearTimeout(timer);
}

/** The pictures of one open design. */
export class Thumbnails {
  /** A design that the server holds and has no picture of, or `null`. */
  private pending: DesignDoc | null;
  /** Counts what was heard of the server, to see whether a failed picture is still wanted. */
  private heard = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** Calls off the wait for an idle browser. */
  private cancelIdle: (() => void) | undefined;
  /** How often what was waiting has been dropped. */
  private drops = 0;
  /** Whether a picture is going to be made. */
  private planned = false;
  /** Not before this time. */
  private next = 0;
  /** One at a time, so that an older picture never replaces a newer one. */
  private queue = Promise.resolve();
  private closed = false;

  constructor(
    private readonly id: string,
    /** The opened design if it has no picture, else `null`. */
    pending: DesignDoc | null,
    private readonly render: typeof draw = draw
  ) {
    this.pending = pending;
  }

  /** The server has `doc` now. */
  saved(doc: DesignDoc) {
    this.pending = doc;
    this.heard++;
    // A save that was on its way when the editor was closed.
    if (this.closed) this.make();
    else this.plan();
  }

  /**
   * The server holds another design than this tab knows, or none: a picture from here would replace
   * a newer one.
   */
  drop() {
    this.pending = null;
    this.heard++;
    this.drops++;
  }

  /** The editor is closed. Makes the picture that is still missing, without waiting. */
  leave() {
    this.closed = true;
    clearTimeout(this.timer);
    this.cancelIdle?.();
    this.make();
  }

  private plan() {
    if (this.planned) return;
    this.planned = true;
    this.timer = setTimeout(
      () => {
        this.cancelIdle = whenIdle(() => {
          this.planned = false;
          this.make();
        });
      },
      Math.max(0, this.next - performance.now())
    );
  }

  private make() {
    const { pending: doc, heard, drops } = this;
    if (!doc) return;
    this.pending = null;
    this.next = performance.now() + GAP_MS;
    this.queue = this.queue
      // It may have been dropped while an older one was on its way.
      .then(() => (drops === this.drops ? this.send(doc) : undefined))
      // The old picture stays. The next save tries again, or leaving does.
      .catch((error) => {
        if (heard === this.heard) this.pending = doc;
        console.warn('No thumbnail was saved.', error);
      });
  }

  private async send(doc: DesignDoc) {
    let png = await this.render(doc, SIDE);
    if (png.size > MOST_BYTES) png = await this.render(doc, SMALL_SIDE);
    // Not through `api/client`, which would ask the user to sign in.
    const response = await fetch(`${designPath(this.id)}/thumbnail`, {
      method: 'PUT',
      headers: { 'content-type': 'image/png' },
      body: png
    });
    if (!response.ok) throw new Error(`The server answered ${response.status}.`);
    sentPictures.set(this.id, (sentPictures.get(this.id) ?? 0) + 1);
  }
}
