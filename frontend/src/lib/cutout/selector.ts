// Asks the worker for areas of one colour, one at a time. A newer question replaces the one that waits,
// and the answer to an older one is dropped.

import type { Box } from './boxes.ts';
import type { Pixels } from './compose.ts';
import type { Selection, WandOptions } from './wand.ts';

export type WandRequest = {
  /** A place on the image, or the corners of a box in it. */
  from: { x: number; y: number } | { corners: Box };
  options: WandOptions;
};

/** `selection` is `null` if the corners have different colours. */
export type WandReply = { selection: Selection | null } | { failed: true };

/** What is used of a `Worker`. */
export type WorkerLike = Pick<Worker, 'postMessage' | 'terminate' | 'onmessage' | 'onerror'>;

type Question = { request: WandRequest; done: (reply: WandReply | null) => void };

const startWorker = (): WorkerLike =>
  new Worker(new URL('./cutout.worker.ts', import.meta.url), { type: 'module' });

export class Selector {
  #worker: WorkerLike | null = null;
  #running: Question | null = null;
  #waiting: Question | null = null;
  readonly #image: Pixels;
  readonly #start: () => WorkerLike;

  constructor(image: Pixels, start = startWorker) {
    this.#image = image;
    this.#start = start;
  }

  /** Starts the worker and gives it a copy of the image, so that the first question is quick. */
  warmUp() {
    if (this.#worker) return;
    const worker = this.#start();
    worker.onmessage = ({ data }: MessageEvent<WandReply>) => this.#answer(data);
    worker.onerror = () => {
      worker.terminate();
      this.#worker = null;
      this.#answer({ failed: true });
    };
    const { width, height, data } = this.#image;
    worker.postMessage({ width, height, data } satisfies Pixels);
    this.#worker = worker;
  }

  /** The answer, or `null` if a newer question or `cancel` came before it. */
  ask(request: WandRequest): Promise<WandReply | null> {
    this.cancel();
    return new Promise((done) => {
      this.#waiting = { request, done };
      this.#next();
    });
  }

  /** Drops whatever was asked. */
  cancel() {
    this.#waiting?.done(null);
    this.#waiting = null;
    // The worker cannot be interrupted, but nobody waits for this answer any more.
    this.#running?.done(null);
  }

  destroy() {
    this.cancel();
    this.#worker?.terminate();
    this.#worker = null;
    this.#running = null;
  }

  #next() {
    if (this.#running || !this.#waiting) return;
    this.#running = this.#waiting;
    this.#waiting = null;
    try {
      this.warmUp();
      this.#worker!.postMessage(this.#running.request);
    } catch {
      this.#answer({ failed: true });
    }
  }

  #answer(reply: WandReply) {
    const question = this.#running;
    this.#running = null;
    question?.done(reply);
    this.#next();
  }
}
