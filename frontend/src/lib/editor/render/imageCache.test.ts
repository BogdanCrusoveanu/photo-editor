import { describe, expect, test, vi } from 'vitest';
import { ImageCache, type LocalImages } from './imageCache.ts';

function setup(local?: LocalImages) {
  const made: HTMLImageElement[] = [];
  const onchange = vi.fn();
  const cache = new ImageCache(
    onchange,
    (id) => `/photo/${id}`,
    local,
    () => {
      const image = {
        onload: null,
        onerror: null,
        src: '',
        naturalWidth: 4,
        naturalHeight: 3
      } as unknown as HTMLImageElement;
      made.push(image);
      return image;
    }
  );
  const settle = (kind: 'onload' | 'onerror') => (made.at(-1)![kind] as () => void)();
  return { cache, made, onchange, settle };
}

describe('ImageCache', () => {
  test('loads once and asks for a redraw when the photo is there', () => {
    const { cache, made, onchange, settle } = setup();
    expect(cache.get('a')).toBeNull();
    expect(cache.get('a')).toBeNull();
    expect(made).toHaveLength(1);
    expect(made[0]!.src).toBe('/photo/a');
    expect(cache.state('a')).toBe('loading');

    settle('onload');
    expect(cache.state('a')).toBe('ready');
    expect(cache.get('a')).toBe(made[0]);
    expect(onchange).toHaveBeenCalledOnce();
  });

  test('tries a failed photo again only when asked', () => {
    const { cache, made, settle } = setup();
    cache.get('a');
    settle('onerror');
    expect(cache.state('a')).toBe('failed');
    expect(cache.get('a')).toBeNull();
    expect(made).toHaveLength(1);

    cache.retry('a');
    expect(made).toHaveLength(2);
    expect(cache.state('a')).toBe('loading');
    settle('onload');
    expect(cache.get('a')).toBe(made[1]);
  });

  test('fails a photo that has no size', () => {
    const { cache, made, settle } = setup();
    cache.get('a');
    Object.assign(made[0]!, { naturalWidth: 0 });
    settle('onload');
    expect(cache.state('a')).toBe('failed');
  });

  test('does not load a photo that is here already', () => {
    const image = {} as HTMLImageElement;
    const { cache, made } = setup((id) => (id === 'here' ? image : null));
    expect([cache.get('here'), cache.state('here')]).toEqual([image, 'ready']);
    expect(made).toHaveLength(0);
    expect([cache.get('a'), cache.state('a')]).toEqual([null, 'loading']);
    expect(made).toHaveLength(1);
  });

  test('stops listening when destroyed', () => {
    const { cache, made } = setup();
    cache.get('a');
    cache.destroy();
    expect(made[0]!.onload).toBeNull();
  });
});
