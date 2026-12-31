// Asks a worker what could be cut out. The worker stays for a while, because it remembers the shapes it
// compares with.

import type { Pixels } from './compose.ts';
import type { WorkerLike } from './selector.ts';
import type { Found } from './suggest.ts';

export type ScanRequest =
  { image: Pixels } | { mask: Uint8Array<ArrayBuffer>; width: number; height: number };
export type ScanReply = { found: Found | null } | { failed: true };

/** How long a worker with nothing to do is kept. It can hold the memory of a large image. */
const IDLE_MS = 30_000;

const startWorker = (): WorkerLike =>
  new Worker(new URL('./suggest.worker.ts', import.meta.url), { type: 'module' });

export class Scanner {
  #idle: { worker: WorkerLike; timer: ReturnType<typeof setTimeout> } | null = null;
  readonly #start: () => WorkerLike;

  constructor(start = startWorker) {
    this.#start = start;
  }

  /** Throws the reason of `signal` once that is aborted. */
  async scan(request: ScanRequest, signal: AbortSignal): Promise<Found | null> {
    signal.throwIfAborted();
    const worker = this.#take();
    const over = new AbortController();
    let answered = false;
    try {
      const reply = await new Promise<ScanReply>((resolve, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason), { signal: over.signal });
        worker.onmessage = ({ data }: MessageEvent<ScanReply>) => {
          answered = true;
          resolve(data);
        };
        worker.onerror = () => reject(new Error('No suggestions'));
        worker.postMessage(request);
      });
      if ('failed' in reply) throw new Error('No suggestions');
      return reply.found;
    } finally {
      over.abort();
      // One that is still at work cannot be interrupted, only ended.
      if (answered) this.#keep(worker);
      else worker.terminate();
    }
  }

  #take(): WorkerLike {
    const idle = this.#idle;
    if (!idle) return this.#start();
    clearTimeout(idle.timer);
    this.#idle = null;
    return idle.worker;
  }

  #keep(worker: WorkerLike) {
    if (this.#idle) {
      worker.terminate();
      return;
    }
    const timer = setTimeout(() => {
      this.#idle = null;
      worker.terminate();
    }, IDLE_MS);
    this.#idle = { worker, timer };
  }
}
