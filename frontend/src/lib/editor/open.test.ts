import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDoc } from '#lib/doc/create.ts';
import { openDesign, renamer } from './open.ts';

function server(status: number, body: unknown) {
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify(body), { status }));
}

const problem = (code: string) => ({ error: { code, message: 'No.' } });
const doc = createDoc({ shape: { kind: 'ellipse' } });

afterEach(() => vi.unstubAllGlobals());

describe('openDesign', () => {
  it('gives the design and its checked document', async () => {
    server(200, { id: 'a', doc });
    expect(await openDesign('a')).toEqual({ state: 'ready', design: { id: 'a', doc }, doc });
  });

  it('tells an unknown design apart from a failure', async () => {
    server(404, problem('NOT_FOUND'));
    expect(await openDesign('a')).toEqual({ state: 'notFound' });
    server(500, problem('INTERNAL'));
    expect(await openDesign('a')).toEqual({ state: 'failed', message: 'No.' });
  });

  it('says when the server cannot be reached', async () => {
    vi.stubGlobal('fetch', async () => Promise.reject(new TypeError()));
    expect(await openDesign('a')).toMatchObject({
      state: 'failed',
      message: expect.stringContaining('Cannot reach the server')
    });
  });

  it('tells a newer document apart from a damaged one', async () => {
    server(200, { id: 'a', doc: { ...doc, version: 2 } });
    expect(await openDesign('a')).toEqual({ state: 'newer' });
    server(200, { id: 'a', doc: { ...doc, width: 0 } });
    expect(await openDesign('a')).toMatchObject({ state: 'failed' });
  });
});

describe('renamer', () => {
  /** Holds each call until it is answered. */
  function slowServer() {
    const calls: { name: string; answer: (status: number) => void }[] = [];
    vi.stubGlobal('fetch', (_: string, init: RequestInit) => {
      const { name } = JSON.parse(init.body as string);
      return new Promise<Response>((resolve) => {
        const answer = (status: number) =>
          resolve(new Response(JSON.stringify(problem('INTERNAL')), { status }));
        calls.push({ name, answer });
      });
    });
    return calls;
  }

  function setUp() {
    const shown: string[] = [];
    const reported: string[] = [];
    const rename = renamer(
      'a',
      'old',
      (name) => shown.push(name),
      (message) => reported.push(message)
    );
    return { rename, shown, reported };
  }

  const sent = (calls: unknown[], count: number) =>
    vi.waitFor(() => expect(calls).toHaveLength(count));

  it('sends one name at a time, and leaves out what was replaced while waiting', async () => {
    const calls = slowServer();
    const { rename } = setUp();
    const done = [rename('one')];
    await sent(calls, 1);
    done.push(rename('two'), rename('three'));
    calls[0]!.answer(200);
    await sent(calls, 2);
    calls[1]!.answer(200);
    await Promise.all(done);
    expect(calls.map((call) => call.name)).toEqual(['one', 'three']);
  });

  it('goes back to the saved name when the last one fails', async () => {
    const calls = slowServer();
    const { rename, shown, reported } = setUp();
    const done = rename('one');
    await sent(calls, 1);
    calls[0]!.answer(500);
    await done;
    expect([shown, reported]).toEqual([['one', 'old'], ['No.']]);
  });

  it('says nothing about a failed name that has been replaced', async () => {
    const calls = slowServer();
    const { rename, shown, reported } = setUp();
    const done = [rename('one')];
    await sent(calls, 1);
    done.push(rename('two'));
    calls[0]!.answer(500);
    await sent(calls, 2);
    calls[1]!.answer(200);
    await Promise.all(done);
    expect([shown, reported]).toEqual([['one', 'two'], []]);
  });
});
