// Uploads photos, a few at a time. Each screen that takes photos has its own queue.

import { ApiError, upload, type UploadOptions } from '../api/client.ts';
import type { Asset } from '../api/generated/Asset.ts';
import type { ErrorCode } from '../api/generated/ErrorCode.ts';
import { checkPhoto } from './files.ts';

const AT_ONCE = 3;
/** What the server would answer again for the same file. */
const FINAL: (ErrorCode | 'OFFLINE')[] = ['FILE_TOO_LARGE', 'IMAGE_TOO_LARGE', 'UNSUPPORTED_IMAGE'];

export type UploadItem = {
  id: number;
  file: File;
  state: 'waiting' | 'uploading' | 'done' | 'failed' | 'cancelled';
  /** From 0 to 1. */
  progress: number;
  /** Why it failed. */
  error: string | null;
  /** False for a file that would only be refused again. */
  retryable: boolean;
  /** What the server made of it, once it is done. */
  asset: Asset | null;
};

type Send = (file: File, options: UploadOptions) => Promise<Asset>;

const send: Send = (file, options) => {
  const form = new FormData();
  form.append('file', file);
  return upload<Asset>('/api/assets', form, options);
};

export class UploadQueue {
  items = $state.raw<UploadItem[]>([]);

  #nextId = 0;
  // Not shown anywhere, so it does not have to be reactive.
  // eslint-disable-next-line svelte/prefer-svelte-reactivity
  #running = new Map<number, AbortController>();
  #onsettled: (item: UploadItem) => void;
  #send: Send;

  /**
   * `onsettled` is called for each photo that is done, has failed or was cancelled, and again after
   * a retry. Not for a file that is refused at once.
   */
  constructor(onsettled: (item: UploadItem) => void = () => {}, sender: Send = send) {
    this.#onsettled = onsettled;
    this.#send = sender;
  }

  /**
   * Adds the files to the queue. Those that cannot be uploaded fail at once, unsent. Returns the ids
   * of their items, in the order of the files.
   */
  uploadPhotos(files: Iterable<File>): number[] {
    const added = Array.from(files, (file): UploadItem => {
      const error = checkPhoto(file);
      return {
        id: this.#nextId++,
        file,
        state: error ? 'failed' : 'waiting',
        progress: 0,
        error,
        retryable: !error,
        asset: null
      };
    });
    this.items = [...this.items, ...added];
    this.#fill();
    return added.map((item) => item.id);
  }

  cancel(id: number) {
    const item = this.#find(id);
    if (item?.state !== 'waiting' && item?.state !== 'uploading') return;
    this.#update(id, { state: 'cancelled' });
    this.#running.get(id)?.abort();
    this.#running.delete(id);
    this.#fill();
    this.#settle(id);
  }

  retry(id: number) {
    const item = this.#find(id);
    if (!item?.retryable || (item.state !== 'failed' && item.state !== 'cancelled')) return;
    this.#update(id, { state: 'waiting', progress: 0, error: null });
    this.#fill();
  }

  /** Takes a file that is finished, one way or another, off the list. */
  dismiss(id: number) {
    const state = this.#find(id)?.state;
    if (state === 'waiting' || state === 'uploading') return;
    this.items = this.items.filter((item) => item.id !== id);
  }

  /** For a screen that is closed. */
  cancelAll() {
    // The waiting ones first, so that none of them starts in place of a cancelled one.
    for (const state of ['waiting', 'uploading']) {
      for (const item of this.items) if (item.state === state) this.cancel(item.id);
    }
  }

  #find(id: number) {
    return this.items.find((item) => item.id === id);
  }

  #update(id: number, changes: Partial<UploadItem>) {
    this.items = this.items.map((item) => (item.id === id ? { ...item, ...changes } : item));
  }

  #settle(id: number) {
    const item = this.#find(id);
    if (item) this.#onsettled(item);
  }

  #fill() {
    while (this.#running.size < AT_ONCE) {
      const next = this.items.find((item) => item.state === 'waiting');
      if (!next) return;
      void this.#start(next);
    }
  }

  async #start({ id, file }: UploadItem) {
    const controller = new AbortController();
    this.#running.set(id, controller);
    this.#update(id, { state: 'uploading' });
    // A cancelled upload may still report, after a retry has already started another one.
    const current = () => this.#running.get(id) === controller;

    let asset: Asset | null = null;
    try {
      asset = await this.#send(file, {
        signal: controller.signal,
        onProgress: (progress) => {
          if (current()) this.#update(id, { progress });
        }
      });
    } catch (error) {
      if (!current()) return;
      const message =
        error instanceof ApiError ? error.message : 'The upload did not work. Try again.';
      const retryable = !(error instanceof ApiError && FINAL.includes(error.code));
      this.#update(id, { state: 'failed', error: message, retryable });
    }
    if (!current()) return;
    this.#running.delete(id);
    if (asset) this.#update(id, { state: 'done', progress: 1, asset });
    this.#fill();
    this.#settle(id);
  }
}
