import { describe, expect, it, vi } from 'vitest';
import { dropTarget, OWN_DATA } from './drop.ts';

/** Stands in for the element: the tests run without a DOM. */
class Area extends EventTarget {
  dropping = false;
  child = {};
  toggleAttribute(_name: string, on: boolean) {
    this.dropping = on;
  }
  contains(node: unknown) {
    return node === this.child;
  }
}

function setup(type?: string) {
  const area = new Area();
  const onfiles = vi.fn();
  dropTarget(onfiles, type)(area as unknown as HTMLElement);
  /** Returns whether the browser's own handling was stopped. */
  function drag(type: string, types: string[], files: string[] = [], to: unknown = null) {
    const event = new Event(type, { cancelable: true });
    Object.assign(event, { dataTransfer: { types, files }, relatedTarget: to });
    area.dispatchEvent(event);
    return event.defaultPrevented;
  }
  return { area, onfiles, drag };
}

describe('dropTarget', () => {
  it('highlights, and gives all the files that are dropped', () => {
    const { area, onfiles, drag } = setup();
    expect(drag('dragover', ['Files'])).toBe(true);
    expect(area.dropping).toBe(true);
    drag('drop', ['Files'], ['a', 'b']);
    expect(area.dropping).toBe(false);
    expect(onfiles).toHaveBeenCalledExactlyOnceWith(['a', 'b'], expect.any(Event));
  });

  it('stays highlighted over a child, and not outside', () => {
    const { area, drag } = setup();
    drag('dragenter', ['Files']);
    drag('dragleave', ['Files'], [], area.child);
    expect(area.dropping).toBe(true);
    drag('dragleave', ['Files']);
    expect(area.dropping).toBe(false);
  });

  it('takes another kind of data instead, if it is given one', () => {
    const { area, onfiles, drag } = setup('own/type');
    expect(drag('dragover', ['Files'])).toBe(false);
    expect(drag('drop', ['Files'], ['a'])).toBe(false);
    expect(area.dropping).toBe(false);
    expect(drag('dragover', ['own/type'])).toBe(true);
    expect(area.dropping).toBe(true);
    drag('drop', ['own/type']);
    expect(onfiles).toHaveBeenCalledExactlyOnceWith([], expect.any(Event));
  });

  it('takes no files that a browser adds to something of the page', () => {
    const { area, onfiles, drag } = setup();
    const types = [`${OWN_DATA}photo`, 'Files'];
    expect(drag('dragover', types)).toBe(false);
    expect(drag('drop', types, ['a'])).toBe(false);
    expect(area.dropping).toBe(false);
    expect(onfiles).not.toHaveBeenCalled();
  });

  it.each(['text/plain', 'own/type'])('ignores %s without files', (type) => {
    const { area, onfiles, drag } = setup();
    expect(drag('dragover', [type])).toBe(false);
    expect(drag('drop', [type])).toBe(false);
    expect(area.dropping).toBe(false);
    expect(onfiles).not.toHaveBeenCalled();
  });
});
