import { describe, expect, it } from 'vitest';
import { ApiError, type UploadOptions } from '../api/client.ts';
import type { Asset } from '../api/generated/Asset.ts';
import { UploadQueue, type UploadItem } from './upload.svelte.ts';

type Call = {
  name: string;
  options: UploadOptions;
  finish: () => Promise<void>;
  fail: (error: Error) => Promise<void>;
};

const settled = () => new Promise<void>((resolve) => setTimeout(resolve));

function setup() {
  const calls: Call[] = [];
  /** What was reported: the name and the state. */
  const settledAs: string[] = [];
  const report = ({ file, state }: UploadItem) => void settledAs.push(`${file.name} ${state}`);
  const queue = new UploadQueue(report, (file, options) => {
    return new Promise<Asset>((resolve, reject) => {
      calls.push({
        name: file.name,
        options,
        finish: () => (resolve({ name: file.name } as Asset), settled()),
        fail: (error) => (reject(error), settled())
      });
    });
  });
  const states = () => queue.items.map((item) => item.state);
  const sent = () => calls.map((call) => call.name);
  return { queue, calls, settledAs, states, sent };
}

const photos = (...names: string[]) =>
  names.map((name) => new File(['x'], name, { type: 'image/png' }));

describe('UploadQueue', () => {
  it('runs three at a time, in order', async () => {
    const { queue, calls, settledAs, states, sent } = setup();
    const added = queue.uploadPhotos(photos('a', 'b', 'c', 'd'));
    expect(added).toEqual(queue.items.map((item) => item.id));
    queue.uploadPhotos(photos('e'));
    expect(sent()).toEqual(['a', 'b', 'c']);

    await calls[1]!.finish();
    expect(sent()).toEqual(['a', 'b', 'c', 'd']);
    expect(states()).toEqual(['uploading', 'done', 'uploading', 'uploading', 'waiting']);
    expect(settledAs).toEqual(['b done']);
    expect(queue.items[1]!.asset).toEqual({ name: 'b' });
  });

  it('sends nothing for a refused file, and uploads the others', () => {
    const { queue, states, sent } = setup();
    queue.uploadPhotos([new File(['x'], 'a.pdf', { type: 'application/pdf' }), ...photos('b')]);
    expect(sent()).toEqual(['b']);
    expect(states()).toEqual(['failed', 'uploading']);
    queue.retry(queue.items[0]!.id);
    expect(sent()).toEqual(['b']);
  });

  it('goes on after a failure, and can retry it', async () => {
    const { queue, calls, settledAs, states, sent } = setup();
    queue.uploadPhotos(photos('a', 'b', 'c', 'd'));
    await calls[0]!.fail(new ApiError(500, 'INTERNAL', 'Broken.'));
    expect(queue.items[0]!).toMatchObject({ state: 'failed', error: 'Broken.' });
    expect(sent()).toEqual(['a', 'b', 'c', 'd']);

    queue.retry(queue.items[0]!.id);
    expect(states()[0]).toBe('waiting');
    await calls[1]!.finish();
    expect(sent()).toEqual(['a', 'b', 'c', 'd', 'a']);
    await calls[4]!.finish();
    expect(settledAs).toEqual(['a failed', 'b done', 'a done']);
  });

  it('does not offer to retry what the server would refuse again', async () => {
    const { queue, calls, sent } = setup();
    queue.uploadPhotos(photos('a'));
    await calls[0]!.fail(new ApiError(415, 'UNSUPPORTED_IMAGE', 'Not supported.'));
    expect(queue.items[0]).toMatchObject({ state: 'failed', retryable: false });
    queue.retry(queue.items[0]!.id);
    expect(sent()).toEqual(['a']);
  });

  it('cancels, and ignores what the cancelled call still reports', async () => {
    const { queue, calls, settledAs, states } = setup();
    queue.uploadPhotos(photos('a'));
    const id = queue.items[0]!.id;
    queue.cancel(id);
    expect(calls[0]!.options.signal?.aborted).toBe(true);

    queue.retry(id);
    calls[0]!.options.onProgress?.(0.5);
    await calls[0]!.fail(new Error('aborted'));
    expect(queue.items[0]!).toMatchObject({ state: 'uploading', progress: 0, error: null });
    expect(states()).toEqual(['uploading']);
    expect(settledAs).toEqual(['a cancelled']);
  });

  it('cancels everything without starting what waits', () => {
    const { queue, states, sent } = setup();
    queue.uploadPhotos(photos('a', 'b', 'c', 'd'));
    queue.cancelAll();
    expect(states()).toEqual(['cancelled', 'cancelled', 'cancelled', 'cancelled']);
    expect(sent()).toEqual(['a', 'b', 'c']);
  });
});
