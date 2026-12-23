import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Panels } from './panels.svelte.ts';

let stored: Map<string, string>;

beforeEach(() => {
  stored = new Map();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => void stored.set(key, value)
  });
});

afterEach(() => vi.unstubAllGlobals());

describe('Panels', () => {
  it('remembers the left panel of a wide screen', () => {
    const panels = new Panels();
    expect(panels.left).toBeNull();
    panels.toggle('layers', false);
    expect(new Panels().left).toBe('layers');
    panels.toggle('layers', false);
    expect(new Panels().left).toBeNull();
  });

  it('opens one sheet at a time on a narrow screen, and does not keep it', () => {
    const panels = new Panels();
    panels.toggle('photos', true);
    panels.toggle('properties', true);
    expect([panels.isOpen('photos', true), panels.isOpen('properties', true)]).toEqual([
      false,
      true
    ]);
    panels.toggle('properties', true);
    expect(panels.sheet).toBeNull();
    expect(stored.size).toBe(0);
  });

  it('has no properties button to toggle on a wide screen', () => {
    const panels = new Panels();
    panels.toggle('properties', false);
    expect([panels.left, panels.isOpen('properties', false), stored.size]).toEqual([null, true, 0]);
  });

  it('works when storage is blocked', () => {
    const blocked = () => {
      throw new Error('blocked');
    };
    vi.stubGlobal('localStorage', { getItem: blocked, setItem: blocked });
    const panels = new Panels();
    panels.toggle('layers', false);
    expect(panels.left).toBe('layers');
  });

  it('starts as usual when what is stored is unreadable', () => {
    for (const value of ['nonsense', 'null', '{"left":"gone"}']) {
      stored.set('editor-panels', value);
      expect(new Panels().left).toBeNull();
    }
  });
});
