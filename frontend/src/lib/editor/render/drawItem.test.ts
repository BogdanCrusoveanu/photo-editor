import { describe, expect, test, vi } from 'vitest';
import { createPhoto, createShape } from '#lib/doc/create.ts';
import { drawItem, paintFill } from './drawItem.ts';
import type { ImageSource } from './imageCache.ts';

/** A context that writes down what is done with it. */
function recorder() {
  const calls: string[] = [];
  const values: Record<string, unknown> = {};
  const ctx = new Proxy(values, {
    get: (_, name: string) =>
      name in values
        ? values[name]
        : (...args: unknown[]) => {
            calls.push(`${name}(${args.filter((a) => typeof a === 'number').join(',')})`);
            return { addColorStop: () => {} };
          },
    set: (_, name: string, value) => {
      values[name] = value;
      return true;
    }
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, calls, values };
}

const photo = { naturalWidth: 400, naturalHeight: 200 } as HTMLImageElement;
const ready: ImageSource = { get: () => photo, state: () => 'ready' };
const content = { assetId: 'a', fit: 'cover', zoom: 1, panX: 0, panY: 0 } as const;

describe('drawItem', () => {
  test('clips the photo to its shape and places it', () => {
    const { ctx, calls } = recorder();
    drawItem(ctx, createPhoto({ w: 200, h: 200, content }), ready);
    expect(calls).toContain('clip()');
    expect(calls.indexOf('clip()')).toBeLessThan(calls.indexOf('drawImage(-100,0,400,200)'));
  });

  test('flips around the middle of the box', () => {
    const { ctx, calls } = recorder();
    drawItem(ctx, createShape({ w: 200, h: 100, flipX: true }), ready);
    expect(calls).toContain('translate(200,0)');
    expect(calls).toContain('scale(-1,1)');
  });

  test('strokes twice as wide, inside the clip', () => {
    const { ctx, calls, values } = recorder();
    drawItem(ctx, createShape({ stroke: { width: 6, color: '#ff0000' } }), ready);
    expect(values.lineWidth).toBe(12);
    expect(calls).toContain('clip()');
    expect(calls.indexOf('clip()')).toBeLessThan(calls.indexOf('stroke()'));
  });

  test('paints a see-through item with a stroke elsewhere first, then draws it once', () => {
    const { ctx, calls, values } = recorder();
    const own = recorder();
    values.globalAlpha = 0.5;
    values.canvas = { width: 1000, height: 1000 };
    values.getTransform = () => ({ a: 1, b: 0, c: 0, d: 1, e: 10, f: 20 });
    vi.stubGlobal('document', {
      createElement: () => ({ width: 0, height: 0, getContext: () => own.ctx })
    });
    drawItem(ctx, createShape({ stroke: { width: 6, color: '#ff0000' } }), ready);
    vi.unstubAllGlobals();

    expect(own.calls).toContain('stroke()');
    expect(calls).not.toContain('stroke()');
    expect(calls).toContain('drawImage(0,0,300,300,10,20,300,300)');
  });
});

describe('an empty frame', () => {
  const words = (hints: boolean) => {
    const { ctx } = recorder();
    const said: string[] = [];
    (ctx as { fillText: unknown }).fillText = (text: string) => said.push(text);
    drawItem(ctx, createPhoto({ w: 200, h: 200 }), ready, hints);
    return said;
  };

  test('asks for a photo in the editor, and not in what is exported', () => {
    expect(words(true)).toEqual(['Add a photo']);
    expect(words(false)).toEqual([]);
  });
});

describe('paintFill', () => {
  test('reads the angle as CSS does', () => {
    const { ctx, calls } = recorder();
    paintFill(ctx, { kind: 'linear', angle: 90, from: '#000000', to: '#ffffff' }, 200, 100);
    const ends = calls[0]!.split(/[(),]/).slice(1, 5).map(Number);
    expect(ends.map((n) => Math.round(n) + 0)).toEqual([0, 50, 200, 50]);
  });
});
