// Calls to the backend, see `api.md`. Every failure is thrown as an `ApiError`.

import type { ErrorCode } from './generated/ErrorCode.ts';

export class ApiError extends Error {
  override name = 'ApiError';

  constructor(
    /** 0 when the server was not reached. */
    readonly status: number,
    readonly code: ErrorCode | 'OFFLINE',
    message: string,
    /** One message per field that was not accepted. */
    readonly fields: Record<string, string> = {}
  ) {
    super(message);
  }
}

export type Options = {
  /** Set to false for calls where "not signed in" is a normal answer. */
  signIn?: boolean;
};

export type UploadOptions = Options & {
  /** From 0 to 1. */
  onProgress?: (fraction: number) => void;
  /** Cancels the upload. The call then fails like one that did not reach the server. */
  signal?: AbortSignal;
};

/** Asks the user to sign in again. Resolves to false if they would not. */
type SignInPrompt = () => Promise<boolean>;

let prompt: SignInPrompt | null = null;
let asking: Promise<boolean> | null = null;
/** Counts the sign-ins, to see whether one happened while a call was on its way. */
let signIns = 0;

/** Sets what a 401 does. Returns a function that removes it again. */
export function onSignInNeeded(next: SignInPrompt): () => void {
  prompt = next;
  return () => {
    if (prompt === next) prompt = null;
  };
}

export function parseError(status: number, body: string): ApiError {
  try {
    const { error } = JSON.parse(body);
    if (typeof error.code === 'string' && typeof error.message === 'string') {
      return new ApiError(status, error.code, error.message, error.fields);
    }
  } catch {
    // Not from the API: a proxy in between answered.
  }
  // A proxy that cannot reach the server says so with these.
  if (status === 502 || status === 503 || status === 504) return offline();
  return new ApiError(status, 'INTERNAL', 'Something went wrong on the server. Try again.');
}

function offline(): ApiError {
  return new ApiError(
    0,
    'OFFLINE',
    'Cannot reach the server. Check your connection and try again.'
  );
}

function parse<T>(status: number, body: string): T {
  if (status < 200 || status >= 300) throw parseError(status, body);
  if (status === 204) return undefined as T;
  try {
    return JSON.parse(body) as T;
  } catch {
    throw parseError(status, body);
  }
}

/** Runs a call, and once more after the user has signed in if it was refused for that. */
async function withSignIn<T>(call: () => Promise<T>, { signIn = true }: Options): Promise<T> {
  const before = signIns;
  try {
    return await call();
  } catch (error) {
    const signedOut = error instanceof ApiError && error.code === 'UNAUTHENTICATED';
    if (!signedOut || !signIn || !prompt) throw error;
    if (signIns === before) {
      // Calls that fail together share one question.
      asking ??= prompt()
        .then((done) => {
          if (done) signIns++;
          return done;
        })
        .finally(() => (asking = null));
      if (!(await asking)) throw error;
    }
    return call();
  }
}

function request<T>(method: string, path: string, body?: unknown, options: Options = {}) {
  return withSignIn(async () => {
    let status: number;
    let text: string;
    try {
      const response = await fetch(path, {
        method,
        headers: body === undefined ? {} : { 'content-type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body)
      });
      status = response.status;
      text = await response.text();
    } catch {
      throw offline();
    }
    return parse<T>(status, text);
  }, options);
}

export const get = <T>(path: string, options?: Options) =>
  request<T>('GET', path, undefined, options);
export const post = <T>(path: string, body?: unknown, options?: Options) =>
  request<T>('POST', path, body, options);
export const put = <T>(path: string, body?: unknown, options?: Options) =>
  request<T>('PUT', path, body, options);
export const patch = <T>(path: string, body?: unknown, options?: Options) =>
  request<T>('PATCH', path, body, options);
export const del = <T>(path: string, options?: Options) =>
  request<T>('DELETE', path, undefined, options);

type ImageOptions = Options & { signal?: AbortSignal };

/** A `POST` of a file that is answered with one. Throws the reason of `signal` once that is aborted. */
export const postImage = (path: string, body: Blob, options?: ImageOptions) =>
  fetchImage(
    path,
    { method: 'POST', headers: body.type ? { 'content-type': body.type } : {}, body },
    options
  );

/** A file. Throws the reason of `signal` once that is aborted. */
export const getImage = (path: string, options?: ImageOptions) => fetchImage(path, {}, options);

function fetchImage(path: string, init: RequestInit, options: ImageOptions = {}): Promise<Blob> {
  const { signal } = options;
  return withSignIn(async () => {
    try {
      const response = await fetch(path, { ...init, signal });
      if (!response.ok) throw parseError(response.status, await response.text());
      return await response.blob();
    } catch (error) {
      signal?.throwIfAborted();
      throw error instanceof ApiError ? error : offline();
    }
  }, options);
}

/** A `POST` of a form that reports how much of it has been sent. */
export function upload<T>(path: string, form: FormData, options: UploadOptions = {}) {
  return withSignIn(
    () =>
      new Promise<T>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        const { signal } = options;
        if (signal?.aborted) return reject(offline());
        xhr.open('POST', path);
        const abort = () => xhr.abort();
        signal?.addEventListener('abort', abort);
        xhr.onloadend = () => signal?.removeEventListener('abort', abort);
        xhr.upload.onprogress = (event) => {
          if (event.lengthComputable) options.onProgress?.(event.loaded / event.total);
        };
        xhr.onload = () => {
          try {
            resolve(parse<T>(xhr.status, xhr.responseText));
          } catch (error) {
            reject(error);
          }
        };
        xhr.onerror = xhr.onabort = xhr.ontimeout = () => reject(offline());
        xhr.send(form);
      }),
    options
  );
}
