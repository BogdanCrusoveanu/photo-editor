import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, get, onSignInNeeded, parseError, post, upload } from './client.ts';

const reply = (status: number, body?: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), { status });
const signedOut = () =>
  reply(401, { error: { code: 'UNAUTHENTICATED', message: 'Please sign in.' } });

let cleanup = () => {};
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function answer(...responses: Response[]) {
  const fetch = vi.fn(async () => responses.shift()!);
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

describe('parseError', () => {
  it('reads the error format of the API', () => {
    const body = {
      error: { code: 'VALIDATION_FAILED', message: 'Not valid.', fields: { email: 'Wrong.' } }
    };
    expect(parseError(422, JSON.stringify(body))).toMatchObject({
      status: 422,
      code: 'VALIDATION_FAILED',
      message: 'Not valid.',
      fields: { email: 'Wrong.' }
    });
  });

  it('copes with an answer that is not from the API', () => {
    for (const body of ['', '<html>', '{}', 'null']) {
      expect(parseError(500, body)).toMatchObject({ code: 'INTERNAL', fields: {} });
    }
    expect(parseError(502, '')).toMatchObject({ status: 0, code: 'OFFLINE' });
  });
});

describe('calls', () => {
  it('gives the body of a success, and nothing for 204', async () => {
    answer(reply(200, { a: 1 }), reply(204));
    expect(await get('/api/x')).toEqual({ a: 1 });
    expect(await post('/api/x')).toBeUndefined();
  });

  it('reports a missing connection as OFFLINE', async () => {
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('Failed to fetch')));
    await expect(get('/api/x')).rejects.toMatchObject({ status: 0, code: 'OFFLINE' });
  });

  it('asks once to sign in, then repeats the calls that failed', async () => {
    const fetch = answer(signedOut(), signedOut(), reply(200, 1), reply(200, 2));
    const prompt = vi.fn(async () => true);
    cleanup = onSignInNeeded(prompt);
    expect(await Promise.all([get('/api/a'), get('/api/b')])).toEqual([1, 2]);
    expect(prompt).toHaveBeenCalledOnce();
    expect(fetch).toHaveBeenCalledTimes(4);
  });

  it('repeats only once', async () => {
    const fetch = answer(signedOut(), signedOut());
    cleanup = onSignInNeeded(async () => true);
    await expect(get('/api/a')).rejects.toBeInstanceOf(ApiError);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('fails if the user does not sign in, or the call did not want the question', async () => {
    answer(signedOut(), signedOut());
    const prompt = vi.fn(async () => false);
    cleanup = onSignInNeeded(prompt);
    await expect(get('/api/a')).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
    await expect(get('/api/a', { signIn: false })).rejects.toMatchObject({ status: 401 });
    expect(prompt).toHaveBeenCalledOnce();
  });
});

describe('upload', () => {
  /** An `XMLHttpRequest` that never gets an answer. */
  function hanging() {
    const request = {
      upload: {},
      onabort: () => {},
      onloadend: () => {},
      open: vi.fn(),
      send: vi.fn(),
      // As in a browser, the end of the request follows.
      abort: vi.fn(() => {
        request.onabort();
        request.onloadend();
      })
    };
    vi.stubGlobal('XMLHttpRequest', function () {
      return request;
    });
    return request;
  }

  it('stops when its signal is aborted', async () => {
    const request = hanging();
    const controller = new AbortController();
    const remove = vi.spyOn(controller.signal, 'removeEventListener');
    const call = upload('/api/x', new FormData(), { signal: controller.signal });
    controller.abort();
    await expect(call).rejects.toBeInstanceOf(ApiError);
    expect(request.abort).toHaveBeenCalledOnce();
    expect(remove).toHaveBeenCalledOnce();
  });

  it('sends nothing if the signal was aborted before', async () => {
    const request = hanging();
    const call = upload('/api/x', new FormData(), { signal: AbortSignal.abort() });
    await expect(call).rejects.toBeInstanceOf(ApiError);
    expect(request.send).not.toHaveBeenCalled();
  });
});
