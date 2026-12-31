import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '#lib/api/client.ts';
import type { Asset } from '#lib/api/generated/Asset.ts';
import { notDeleted, PhotoLibrary, SEARCH_DELAY } from './photos.svelte.ts';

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
  it('loads page after page, of its kind, until there are no more', async () => {
    const calls = server(page(['a', 'b'], 'x y'), page(['b', 'c'], null));
    const library = new PhotoLibrary('upload');
    await library.load();
    await library.load();
    await library.load();
    expect(ids(library)).toEqual(['a', 'b', 'c']);
    expect(calls).toEqual([
      'GET /api/assets?kind=upload',
      'GET /api/assets?kind=upload&cursor=x+y'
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

/** Answers each search when it is told to, with one item named after the search. */
function slowServer() {
  const waiting = new Map<string, () => void>();
  const asked: string[] = [];
  vi.stubGlobal('fetch', (path: string) => {
    const q = new URL(path, 'http://x').searchParams.get('q') ?? '';
    asked.push(q);
    return new Promise<Response>((resolve) =>
      waiting.set(q, () =>
        resolve(new Response(JSON.stringify({ items: [photo(`found ${q}`)], nextCursor: null })))
      )
    );
  });
  const answer = async (q: string) => {
    waiting.get(q)!();
    await vi.advanceTimersByTimeAsync(0);
  };
  return { asked, answer };
}

describe('searching', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  async function opened() {
    const { asked, answer } = slowServer();
    const library = new PhotoLibrary('cutout');
    void library.load();
    await answer('');
    const type = async (q: string, wait = SEARCH_DELAY) => {
      library.search(q);
      await vi.advanceTimersByTimeAsync(wait);
    };
    return { library, asked, answer, type };
  }

  it('waits until no more is typed', async () => {
    const { asked, type } = await opened();
    await type('l', SEARCH_DELAY - 1);
    await type('lo', SEARCH_DELAY - 1);
    await type('logo', SEARCH_DELAY - 1);
    expect(asked).toEqual(['']);
    await vi.advanceTimersByTimeAsync(1);
    expect(asked).toEqual(['', 'logo']);
  });

  it('never shows an answer to an older search, whatever order they arrive in', async () => {
    const { library, answer, type } = await opened();
    await type('lo');
    await type('logo');
    await answer('lo');
    expect(ids(library)).toEqual(['found ']);
    expect([library.stale, library.loading]).toEqual([true, true]);
    await answer('logo');
    expect(ids(library)).toEqual(['found logo']);
    expect([library.stale, library.loading]).toEqual([false, false]);

    await type('a');
    await type('ab');
    await answer('ab');
    await answer('a');
    expect(ids(library)).toEqual(['found ab']);
  });

  it('goes back to what is shown without asking again', async () => {
    const { library, asked, answer, type } = await opened();
    await type('x');
    await type(' ');
    await answer('x');
    expect(ids(library)).toEqual(['found ']);
    expect([library.stale, library.loading]).toEqual([false, false]);
    expect(asked).toEqual(['', 'x']);
  });

  it('keeps what was added, renamed and deleted while an answer was on its way', async () => {
    const library = new PhotoLibrary();
    const { answer } = slowServer();
    void library.load();
    library.add(photo('new'));
    await answer('');
    expect(ids(library)).toEqual(['new', 'found ']);

    void library.searchNow('x');
    vi.stubGlobal('fetch', async () => new Response(null, { status: 204 }));
    await library.remove('found x');
    await answer('x');
    expect(ids(library)).toEqual([]);
  });
});

it('shows the new name in place', async () => {
  const renamed = { ...photo('a'), name: 'Logo' };
  const calls = server(page(['a', 'b'], null), [200, renamed]);
  const library = new PhotoLibrary();
  await library.load();
  await library.rename('a', 'Logo');
  expect(library.items.map(({ name }) => name)).toEqual(['Logo', 'b']);
  expect(calls[1]).toBe('PATCH /api/assets/a');
});

it('hears of changes from another list', async () => {
  server(
    page(['a', 'b'], null),
    page(['a', 'b'], null),
    [200, { ...photo('a'), name: 'Logo' }],
    [204]
  );
  const [here, there] = [new PhotoLibrary(), new PhotoLibrary()];
  const stop = there.listen();
  await here.load();
  await there.load();
  await here.rename('a', 'Logo');
  await here.remove('b');
  await vi.waitFor(() => expect(there.items.map(({ name }) => name)).toEqual(['Logo']));
  stop();
});

it('says how many designs keep a photo', () => {
  const error = new ApiError(409, 'ASSET_IN_USE', 'It is used in 2 designs.');
  expect(notDeleted(photo('Logo'), error)).toBe(
    '“Logo” was not deleted. It is used in 2 designs. You can delete it when no design uses it.'
  );
});
