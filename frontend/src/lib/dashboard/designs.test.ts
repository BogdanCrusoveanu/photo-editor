import { afterEach, describe, expect, it, vi } from 'vitest';
import { DesignList } from './designs.svelte.ts';

const design = (id: string) => ({ id, name: id });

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
  [200, { items: ids.map(design), nextCursor }] as [number, unknown];
const problem = (code: string) => ({ error: { code, message: 'No.' } });
const ids = (list: DesignList) => list.items.map((item) => item.id);

afterEach(() => vi.unstubAllGlobals());

describe('DesignList', () => {
  it('loads page after page, each design once, until there are no more', async () => {
    const calls = server(page(['a', 'b'], 'x y'), page(['b', 'c'], null));
    const list = new DesignList();
    await list.load();
    await list.load();
    await list.load();
    expect(ids(list)).toEqual(['a', 'b', 'c']);
    expect(calls).toEqual(['GET /api/designs', 'GET /api/designs?cursor=x%20y']);
  });

  it('keeps what it has when a page fails, and can try again', async () => {
    server(page(['a'], 'next'), [500, problem('INTERNAL')], page(['b'], null));
    const list = new DesignList();
    await list.load();
    await list.load();
    expect([ids(list), list.error]).toEqual([['a'], 'No.']);
    await list.load();
    expect([ids(list), list.error]).toEqual([['a', 'b'], '']);
  });

  it('puts a copy first, without its document', async () => {
    server(page(['a'], null), [201, { ...design('a2'), doc: {} }]);
    const list = new DesignList();
    await list.load();
    await list.duplicate('a');
    expect(list.items).toEqual([design('a2'), design('a')]);
  });

  it('renames in place', async () => {
    server(page(['a', 'b'], null), [200, { id: 'b', name: 'New' }]);
    const list = new DesignList();
    await list.load();
    await list.rename('b', 'New');
    expect(list.items).toEqual([design('a'), { id: 'b', name: 'New' }]);
  });

  it('drops a deleted design, also one that was deleted elsewhere', async () => {
    server(page(['a', 'b', 'c'], null), [204], [404, problem('NOT_FOUND')], [500, problem('X')]);
    const list = new DesignList();
    await list.load();
    await list.remove('a');
    await list.remove('b');
    await expect(list.remove('c')).rejects.toThrow('No.');
    expect(ids(list)).toEqual(['c']);
  });
});
