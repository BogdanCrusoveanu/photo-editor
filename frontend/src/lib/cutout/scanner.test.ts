import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Scanner, type ScanReply } from './scanner.ts';
import type { WorkerLike } from './selector.ts';

const request = { mask: new Uint8Array(1), width: 1, height: 1 };

function setUp() {
  const workers: (WorkerLike & { answer: (reply: ScanReply) => void })[] = [];
  const scanner = new Scanner(() => {
    const worker = {
      postMessage: vi.fn(),
      terminate: vi.fn(),
      onmessage: null as WorkerLike['onmessage'],
      onerror: null as WorkerLike['onerror'],
      answer(data: ScanReply) {
        worker.onmessage?.call(worker as unknown as Worker, { data } as MessageEvent);
      }
    };
    workers.push(worker);
    return worker;
  });
  return { workers, scanner };
}

describe('Scanner', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('uses one worker again, and ends it when it has had nothing to do for a while', async () => {
    const { workers, scanner } = setUp();
    const { signal } = new AbortController();
    for (let i = 0; i < 2; i++) {
      const found = scanner.scan(request, signal);
      workers[0]!.answer({ found: null });
      expect(await found).toBeNull();
    }
    expect(workers).toHaveLength(1);
    expect(workers[0]!.terminate).not.toHaveBeenCalled();
    vi.advanceTimersByTime(30_000);
    expect(workers[0]!.terminate).toHaveBeenCalledOnce();
    void scanner.scan(request, signal);
    expect(workers).toHaveLength(2);
  });

  it('does not end a worker that got to work again', async () => {
    const { workers, scanner } = setUp();
    const { signal } = new AbortController();
    const first = scanner.scan(request, signal);
    workers[0]!.answer({ found: null });
    await first;
    void scanner.scan(request, signal);
    vi.advanceTimersByTime(60_000);
    expect(workers[0]!.terminate).not.toHaveBeenCalled();
  });

  it('ends a worker whose answer nobody waits for', async () => {
    const { workers, scanner } = setUp();
    const stop = new AbortController();
    const found = scanner.scan(request, stop.signal);
    stop.abort();
    await expect(found).rejects.toBe(stop.signal.reason);
    expect(workers[0]!.terminate).toHaveBeenCalledOnce();
    void scanner.scan(request, new AbortController().signal);
    expect(workers).toHaveLength(2);
  });

  it('throws if the worker failed', async () => {
    const { workers, scanner } = setUp();
    const found = scanner.scan(request, new AbortController().signal);
    workers[0]!.answer({ failed: true });
    await expect(found).rejects.toThrow('No suggestions');
  });
});
