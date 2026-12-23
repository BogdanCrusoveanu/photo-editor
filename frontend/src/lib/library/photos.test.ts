import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Asset } from '#lib/api/generated/Asset.ts';
import { PhotoLibrary } from './photos.svelte.ts';

const photo = (id: string) => ({ id, name: id }) as Asset;

/** Answers the calls in turn, and keeps what was asked. */
function server(...answers: [status: number, body?: unknown][]) {
  const calls: string[] = [];
  vi.stubGlobal('fetch', async (path: string, init: RequestInit) => {
    calls.push(`${init.method} ${path}`);
    const [status, body] = answers.shift()!;
    return new Response(body === undefined ? null : JSON.stringify(body), { status });
  });
  return calls;
}

const page = (ids: string[], nextCursor: string | null) =>
  [200, { items: ids.map(photo), nextCursor }] as [number, unknown];
const problem = (code: string) => ({ error: { code, message: 'No.' } });
const ids = (library: PhotoLibrary) => library.items.map((item) => item.id);

afterEach(() => vi.unstubAllGlobals());

describe('PhotoLibrary', () => {
  it('loads page after page, only uploads, until there are no more', async () => {
    const calls = server(page(['a', 'b'], 'x y'), page(['b', 'c'], null));
    const library = new PhotoLibrary();
    await library.load();
    await library.load();
    await library.load();
    expect(ids(library)).toEqual(['a', 'b', 'c']);
    expect(calls).toEqual([
      'GET /api/assets?kind=upload',
      'GET /api/assets?kind=upload&cursor=x%20y'
    ]);
  });

  it('keeps what it has when a page fails, and can try again', async () => {
    server(page(['a'], 'next'), [500, problem('INTERNAL')], page(['b'], null));
    const library = new PhotoLibrary();
    await library.load();
    await library.load();
    expect([ids(library), library.error]).toEqual([['a'], 'No.']);
    await library.load();
    expect([ids(library), library.error]).toEqual([['a', 'b'], '']);
  });

  it('puts a new photo first, once, also one from before the list was loaded', async () => {
    server(page(['b', 'a'], null));
    const library = new PhotoLibrary();
    library.add(photo('b'));
    await library.load();
    library.add(photo('c'));
    library.add(photo('a'));
    expect(ids(library)).toEqual(['c', 'b', 'a']);
  });

  it('keeps a photo that a design uses, and drops one that is gone already', async () => {
    server(page(['a', 'b'], null), [409, problem('ASSET_IN_USE')], [404, problem('NOT_FOUND')]);
    const library = new PhotoLibrary();
    await library.load();
    await expect(library.remove('a')).rejects.toMatchObject({ code: 'ASSET_IN_USE' });
    expect(library.isGoing('a')).toBe(false);
    await library.remove('b');
    expect(ids(library)).toEqual(['a']);
  });

  it('knows which photos are being deleted', async () => {
    server(page(['a', 'b'], null), [204]);
    const library = new PhotoLibrary();
    await library.load();
    const removed = library.remove('a');
    expect(['a', 'b'].map((id) => library.isGoing(id))).toEqual([true, false]);
    await removed;
    expect(library.isGoing('a')).toBe(false);
    expect(ids(library)).toEqual(['b']);
  });
});
