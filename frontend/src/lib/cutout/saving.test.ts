import { describe, expect, test } from 'vitest';
import type { Asset } from '#lib/api/generated/Asset.ts';
import { Saving } from './saving.svelte.ts';
import { CutoutSession } from './session.svelte.ts';

function setup(savedAs?: string) {
  const pixels = { width: 2, height: 2, data: new Uint8ClampedArray(16).fill(255) };
  const session = new CutoutSession(pixels, savedAs ?? 'Logo');
  const names: string[] = [];
  const reports: string[] = [];
  const saving = new Saving(
    session,
    {
      report: (message) => reports.push(message),
      save: async ({ name }) => {
        names.push(name);
        return { name } as Asset;
      },
      next: async (name) => `${name} 2`
    },
    savedAs
  );
  const save = () => saving.save(async () => new Blob());
  const follow = async () => {
    saving.follow();
    await Promise.resolve();
    await Promise.resolve();
  };
  return { session, saving, names, reports, save, follow };
}

describe('Saving', () => {
  test('only an image that was worked on is unsaved', async () => {
    const { session, saving, save } = setup();
    expect(saving.dirty).toBe(false);
    session.change({ trim: true });
    expect(saving.dirty).toBe(true);
    expect(await save()).toBe(true);
    expect(saving.dirty).toBe(false);
    session.undo();
    expect(saving.dirty).toBe(true);
    session.redo();
    expect(saving.dirty).toBe(false);
  });

  test('an edit after saving suggests the next name, and undoing it takes that back', async () => {
    const { session, names, save, follow } = setup('Logo');
    session.change({ trim: true });
    await follow();
    expect(session.name).toBe('Logo 2');
    session.undo();
    await follow();
    expect(session.name).toBe('Logo');
    session.redo();
    await save();
    expect(names).toEqual(['Logo 2']);
  });

  test('a name that the user gave stays', async () => {
    const { session, names, save, follow } = setup('Logo');
    session.name = 'Sign';
    session.change({ trim: true });
    await follow();
    await save();
    expect(names).toEqual(['Sign']);
  });

  test('the same picture is not saved twice', async () => {
    const { names, reports, save } = setup();
    await save();
    await save();
    expect(names).toEqual(['Logo']);
    expect(reports).toEqual(['Saved to My PNGs', 'Already saved to My PNGs']);
  });

  test('a name that is cleared while the next one is looked up is not saved', async () => {
    const { session, names, save } = setup('Logo');
    session.change({ trim: true });
    const running = save();
    session.name = '';
    expect(await running).toBe(false);
    expect(names).toEqual([]);
  });

  test('undoing everything while the next name is looked up saves no copy', async () => {
    const { session, names, reports, save } = setup('Logo');
    session.change({ trim: true });
    const running = save();
    session.undo();
    expect(await running).toBe(true);
    expect(names).toEqual([]);
    expect(reports).toEqual(['Already saved to My PNGs']);
  });

  test('a drag that is still going on is unsaved work', () => {
    const { session, saving } = setup();
    session.preview({ crop: { x: 0, y: 0, w: 1, h: 1 } });
    expect(saving.dirty).toBe(true);
    session.cancel();
    expect(saving.dirty).toBe(false);
  });

  test('what is done during a save is not in it', async () => {
    const { session, saving, save } = setup();
    const running = save();
    await Promise.resolve();
    await Promise.resolve();
    session.change({ trim: true });
    await running;
    expect(saving.dirty).toBe(true);
  });
});
