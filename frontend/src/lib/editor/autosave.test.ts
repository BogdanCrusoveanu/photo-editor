import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { onSignInNeeded } from '#lib/api/client.ts';
import { createDoc, createPhoto } from '#lib/doc/create.ts';
import { moveItems } from '#lib/doc/ops.ts';
import { parseDoc } from '#lib/doc/schema.ts';
import type { DesignDoc } from '#lib/doc/types.ts';
import { Autosave } from './autosave.svelte.ts';
import { commands } from './commands.ts';
import { EditorStore } from './store.svelte.ts';

type Answer = 'ok' | 'offline' | 'lost' | number;

const CODES: Record<number, string> = {
  401: 'UNAUTHENTICATED',
  404: 'NOT_FOUND',
  409: 'REVISION_CONFLICT',
  413: 'FILE_TOO_LARGE',
  500: 'INTERNAL'
};

/** The fields in the opposite order, as the server may give them back. */
const reordered = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(reordered);
  if (typeof value !== 'object' || value === null) return value;
  const entries = Object.entries(value).map(([key, field]) => [key, reordered(field)]);
  return Object.fromEntries(entries.reverse());
};

/** Keeps one design like the backend does. `next` holds how the coming calls end, then all are ok. */
function fakeApi(doc: DesignDoc) {
  const api = {
    revision: 1,
    doc: doc as unknown,
    next: [] as Answer[],
    /** How long an answer takes. */
    delay: 0,
    puts: [] as { revision: number; doc: DesignDoc }[],
    created: [] as { name: string; doc: DesignDoc }[],
    running: 0,
    mostRunning: 0
  };
  const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
  const refuse = (status: number) =>
    reply(status, { error: { code: CODES[status], message: `Refused with ${status}.` } });
  const design = () => ({ id: 'a', revision: api.revision, doc: reordered(api.doc) });

  function answer(method: string, body: { revision: number; name: string; doc: DesignDoc }) {
    const next = api.next.shift() ?? 'ok';
    if (method === 'PUT') api.puts.push(body);
    if (next === 'offline') throw new TypeError('Failed to fetch');
    if (typeof next === 'number') return refuse(next);
    if (method === 'GET') return reply(200, design());
    if (method === 'POST') {
      api.created.push(body);
      return reply(201, { ...design(), id: 'b' });
    }
    if (body.revision !== api.revision) return refuse(409);
    api.doc = body.doc;
    api.revision++;
    if (next === 'lost') throw new TypeError('Failed to fetch');
    return reply(200, design());
  }

  vi.stubGlobal('fetch', async (_: string, init: RequestInit) => {
    api.mostRunning = Math.max(api.mostRunning, ++api.running);
    try {
      if (api.delay > 0) await new Promise((resolve) => setTimeout(resolve, api.delay));
      return answer(init.method!, JSON.parse((init.body as string) ?? '{}'));
    } finally {
      api.running--;
    }
  });
  return api;
}

function setUp() {
  const store = new EditorStore(createDoc({ items: [createPhoto({ id: 'p' })] }));
  const reported: string[] = [];
  const held: (DesignDoc | null)[] = [];
  const autosave = new Autosave(
    store,
    { id: 'a', revision: 1 },
    (text) => reported.push(text),
    (doc) => held.push(doc)
  );
  const api = fakeApi(store.doc);
  const move = (doc: DesignDoc) => moveItems(doc, ['p'], 1, 0);
  // In the editor, an effect makes the calls to `changed`.
  const edit = () => {
    store.commit('Move', move);
    autosave.changed();
  };
  const begin = () => {
    store.begin();
    autosave.changed();
  };
  // Each a pixel further, so that none leaves the document as it was saved.
  let moved = 0;
  const preview = () => {
    moved += 1;
    store.preview((doc) => moveItems(doc, ['p'], moved, 0));
    autosave.changed();
  };
  const end = () => {
    store.end('Move');
    autosave.changed();
  };
  const undo = () => {
    store.undo();
    autosave.changed();
  };
  return { store, autosave, api, reported, held, edit, begin, preview, end, undo };
}

const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const HOUR = 3_600_000;

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('what it tells of the server', () => {
  it('passes on each design that was saved', async () => {
    const { store, held, edit } = setUp();
    edit();
    await pass(1500);
    expect(held).toEqual([store.doc]);
  });

  it('says that a conflict leaves it with another, also after the edits went into a copy', async () => {
    const { autosave, api, held, edit } = setUp();
    api.next = [409];
    edit();
    await pass(1500);
    await autosave.keepCopy('Design');
    expect(held).toEqual([null]);
  });
});

describe('when it saves', () => {
  it('gives a burst of edits one save, 1.5 s after the last', async () => {
    const { store, autosave, api, edit } = setUp();
    for (let n = 0; n < 5; n++) {
      edit();
      await pass(1000);
    }
    expect([api.puts.length, autosave.state]).toEqual([0, 'saving']);
    await pass(500);
    expect(api.puts).toEqual([{ revision: 1, doc: store.doc }]);
    expect([autosave.state, autosave.dirty]).toEqual(['saved', false]);
    await pass(HOUR);
    expect(api.puts).toHaveLength(1);
  });

  it('saves a lock, which is there when the design is opened again, and its undo', async () => {
    const { store, autosave, api, undo } = setUp();
    const saved = () => parseDoc(api.doc);
    store.selection = ['p'];
    commands.toggleLock.run(store);
    autosave.changed();
    await pass(1500);
    expect(saved()).toEqual(store.doc);
    expect(saved().items[0]!.lock).toBe('position');
    undo();
    await pass(1500);
    expect(saved().items[0]!.lock).toBe('none');
  });

  it('waits at most 10 s while edits keep coming', async () => {
    const { api, edit } = setUp();
    for (let n = 0; n < 9; n++) {
      edit();
      await pass(1000);
    }
    edit();
    await pass(999);
    expect(api.puts).toHaveLength(0);
    await pass(1);
    expect(api.puts).toHaveLength(1);
  });

  it('saves an edit made during a save afterwards, never two at once', async () => {
    const { store, autosave, api, edit } = setUp();
    api.delay = 5000;
    edit();
    await pass(1500);
    edit();
    await pass(4000);
    expect(api.puts).toHaveLength(0);
    await pass(1000);
    expect([api.puts.length, autosave.state]).toEqual([1, 'saving']);
    await pass(10_000);
    expect(api.puts.map((put) => put.revision)).toEqual([1, 2]);
    expect(api.doc).toEqual(store.doc);
    expect([api.mostRunning, autosave.state]).toEqual([1, 'saved']);
  });

  it('does not save between begin and end', async () => {
    const { store, api, begin, preview, end } = setUp();
    begin();
    for (let n = 0; n < 20; n++) {
      preview();
      await pass(2000);
    }
    expect(api.puts).toHaveLength(0);
    end();
    await pass(0);
    expect(api.puts).toEqual([{ revision: 1, doc: store.doc }]);
  });

  it('has nothing to save after an undo back to the saved design', async () => {
    const { autosave, api, edit, undo } = setUp();
    edit();
    undo();
    expect(autosave.state).toBe('saved');
    await pass(HOUR);
    expect(api.puts).toHaveLength(0);
  });

  it('saves the undo of an edit whose save is on its way', async () => {
    const { store, autosave, api, edit, undo } = setUp();
    api.delay = 1000;
    edit();
    await pass(1500);
    undo();
    expect(autosave.dirty).toBe(true);
    await pass(HOUR);
    expect(api.puts).toHaveLength(2);
    expect(api.doc).toEqual(store.doc);
  });

  it('stops when the editor is closed', async () => {
    const { autosave, api, edit } = setUp();
    edit();
    autosave.stop();
    await pass(HOUR);
    expect(api.puts).toHaveLength(0);
  });
});

describe('saveNow', () => {
  it('saves at once, with what changes in the meantime', async () => {
    const { store, autosave, api, edit } = setUp();
    api.delay = 1000;
    edit();
    const done = autosave.saveNow();
    await pass(500);
    edit();
    await pass(1500);
    expect(await done).toBe(true);
    expect(api.puts).toHaveLength(2);
    expect(api.doc).toEqual(store.doc);
  });

  it('sends nothing when all is saved', async () => {
    const { autosave, api } = setUp();
    expect(await autosave.saveNow()).toBe(true);
    expect(api.puts).toHaveLength(0);
  });

  it('waits for the end of an open change', async () => {
    const { autosave, api, begin, preview, end } = setUp();
    begin();
    preview();
    expect(await autosave.saveNow()).toBe(false);
    await pass(5000);
    expect(api.puts).toHaveLength(0);
    end();
    await pass(0);
    expect(api.puts).toHaveLength(1);
  });

  it('is done with adjusting a photo, which could stay open for long', async () => {
    const { store, autosave, api } = setUp();
    store.adjustPhoto('p');
    store.preview((doc) => moveItems(doc, ['p'], 5, 0));
    expect(await autosave.saveNow()).toBe(true);
    expect(api.puts).toHaveLength(1);
    expect([store.adjusting, store.undoLabel]).toEqual([null, 'Adjust photo']);
  });
});

describe('without a connection', () => {
  it('tries again after 2, 4, 8 up to 60 s, with the newest design', async () => {
    const { store, autosave, api, edit } = setUp();
    api.next = Array(8).fill('offline');
    edit();
    await pass(1500);
    expect([api.puts.length, autosave.state]).toEqual([1, 'offline']);
    let count = 1;
    for (const seconds of [2, 4, 8, 16, 32, 60, 60]) {
      edit();
      await pass(seconds * 1000 - 1);
      expect(api.puts).toHaveLength(count);
      await pass(1);
      expect(api.puts).toHaveLength(++count);
    }
    expect(autosave.state).toBe('offline');
    await pass(60_000);
    expect(autosave.state).toBe('saved');
    expect(api.doc).toEqual(store.doc);
  });

  it('tries again after an error of the server', async () => {
    const { autosave, api, edit } = setUp();
    api.next = [500];
    edit();
    await pass(1500);
    expect(autosave.state).toBe('offline');
    await pass(2000);
    expect(autosave.state).toBe('saved');
  });

  it('tries at once when the browser is back online', async () => {
    const { autosave, api, edit } = setUp();
    api.next = Array(5).fill('offline');
    edit();
    await pass(1500 + 2000 + 4000 + 8000);
    autosave.online();
    await pass(0);
    expect([api.puts.length, autosave.state]).toEqual([5, 'offline']);
    await pass(2000);
    expect(autosave.state).toBe('saved');
  });

  it('keeps a due retry out of an open change', async () => {
    const { autosave, api, edit, begin, preview, end } = setUp();
    api.next = ['offline'];
    edit();
    await pass(1500);
    begin();
    preview();
    await pass(HOUR);
    expect(api.puts).toHaveLength(1);
    end();
    await pass(1500);
    expect([api.puts.length, autosave.state]).toEqual([2, 'saved']);
  });

  it('sees that a conflict is with its own save, whose answer was lost', async () => {
    const { store, autosave, api, edit } = setUp();
    api.next = ['lost', 'offline'];
    edit();
    await pass(1500);
    edit();
    await pass(2000);
    edit();
    await pass(4000);
    expect([autosave.state, autosave.conflict]).toEqual(['saved', null]);
    expect([api.revision, api.doc]).toEqual([3, store.doc]);
  });

  it('still sees a real conflict after a lost answer', async () => {
    const { autosave, api, edit } = setUp();
    api.next = ['lost'];
    edit();
    await pass(1500);
    const other = createDoc({ width: 500 });
    Object.assign(api, { doc: other, revision: 3 });
    await pass(2000);
    expect(autosave.conflict).toBe('changed');
    expect(api.doc).toBe(other);
  });

  it('does not take a refused save for one whose answer was lost', async () => {
    const { store, autosave, api, edit } = setUp();
    api.next = ['offline'];
    edit();
    await pass(1500);
    // Another tab saves the very design that this one is about to send.
    edit();
    Object.assign(api, { doc: structuredClone(store.doc), revision: 2 });
    // The save is refused, and then the connection is gone while looking at why.
    api.next = ['ok', 'offline'];
    await pass(2000);
    expect([autosave.state, autosave.conflict]).toEqual(['offline', null]);
    edit();
    await pass(4000);
    expect([autosave.conflict, api.revision]).toEqual(['changed', 2]);
  });

  it('does not take a later save of another tab for its own', async () => {
    const { store, autosave, api, edit } = setUp();
    api.next = ['offline'];
    edit();
    await pass(1500);
    // The same design again, but two saves further: ours can only be the next one.
    Object.assign(api, { doc: structuredClone(store.doc), revision: 3 });
    edit();
    await pass(2000);
    expect([autosave.conflict, api.revision]).toEqual(['changed', 3]);
  });
});

describe('refused', () => {
  it('says why once, and tries again after an edit', async () => {
    const { autosave, api, reported, edit } = setUp();
    api.next = [413, 413];
    edit();
    await pass(HOUR);
    expect([api.puts.length, autosave.state]).toEqual([1, 'failed']);
    edit();
    await pass(1500);
    expect(reported).toEqual(['Refused with 413.']);
    edit();
    await pass(1500);
    expect([api.puts.length, autosave.state]).toEqual([3, 'saved']);
  });

  it('leaves the next save to a user who would not sign in', async () => {
    const { autosave, api, reported, edit } = setUp();
    const prompt = vi.fn(async () => false);
    const remove = onSignInNeeded(prompt);
    api.next = [401];
    edit();
    await pass(1500);
    edit();
    await pass(HOUR);
    expect(prompt).toHaveBeenCalledOnce();
    expect([api.puts.length, autosave.state, reported]).toEqual([1, 'failed', []]);
    expect(await autosave.saveNow()).toBe(true);
    remove();
  });

  it('goes on after signing in', async () => {
    const { autosave, api, edit } = setUp();
    const remove = onSignInNeeded(async () => true);
    api.next = [401];
    edit();
    await pass(1500);
    expect([api.puts.length, autosave.state]).toEqual([2, 'saved']);
    remove();
  });
});

describe('a conflict', () => {
  const other = createDoc({ width: 500 });

  async function conflicted() {
    const all = setUp();
    Object.assign(all.api, { doc: other, revision: 2 });
    all.edit();
    await pass(1500);
    return all;
  }

  it('stops all saving, and overwrites nothing', async () => {
    const { autosave, api, edit } = await conflicted();
    expect([autosave.state, autosave.conflict, autosave.asking]).toEqual([
      'failed',
      'changed',
      true
    ]);
    autosave.asking = false;
    edit();
    autosave.online();
    expect(await autosave.saveNow()).toBe(false);
    await pass(HOUR);
    expect(api.puts).toHaveLength(1);
    expect(api.doc).toBe(other);
    expect([autosave.asking, autosave.dirty]).toEqual([true, true]);
  });

  it('can load the other version, with ours one undo away', async () => {
    const { store, autosave, api, undo } = await conflicted();
    const ours = store.doc;
    await autosave.loadOther();
    expect(store.doc).toEqual(other);
    expect([autosave.state, autosave.conflict, autosave.asking, autosave.dirty]).toEqual([
      'saved',
      null,
      false,
      false
    ]);
    undo();
    expect(store.doc).toBe(ours);
    await pass(1500);
    expect(api.puts.at(-1)).toEqual({ revision: 2, doc: ours });
    expect([autosave.state, api.revision]).toEqual(['saved', 3]);
  });

  it('can keep ours as a new design', async () => {
    const { store, autosave, api } = await conflicted();
    expect(await autosave.keepCopy('n'.repeat(120))).toBe('b');
    expect(api.created).toEqual([{ name: `${'n'.repeat(115)} copy`, doc: store.doc }]);
    expect(api.doc).toBe(other);
    expect([autosave.conflict, autosave.dirty]).toEqual([null, false]);
  });

  it('stays when the choice fails', async () => {
    const { autosave, api } = await conflicted();
    api.next = ['offline', 'offline'];
    expect(await autosave.loadOther()).toMatchObject({ state: 'failed' });
    await expect(autosave.keepCopy('Mine')).rejects.toMatchObject({ code: 'OFFLINE' });
    expect([autosave.conflict, autosave.asking, autosave.dirty]).toEqual(['changed', true, true]);
  });

  it('is also a design that was deleted', async () => {
    const { autosave, api, edit } = setUp();
    api.next = [404];
    edit();
    await pass(HOUR);
    expect([api.puts.length, autosave.conflict, autosave.asking]).toEqual([1, 'deleted', true]);
  });
});
