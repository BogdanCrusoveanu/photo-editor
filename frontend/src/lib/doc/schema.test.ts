import { describe, expect, expectTypeOf, test } from 'vitest';
import type { z } from 'zod';
import { createDoc, createPhoto, createShape, createText } from './create.ts';
import { designSchema, DocError, parseDoc } from './schema.ts';
import type { DesignDoc } from './types.ts';

// Checked by `npm run check`, not when the tests run.
test('the zod type and the TypeScript type are the same', () => {
  expectTypeOf<z.infer<typeof designSchema>>().toEqualTypeOf<DesignDoc>();
});

const full = () =>
  createDoc({
    items: [
      createPhoto({ content: { assetId: 'a', fit: 'cover', zoom: 1, panX: 0, panY: 0 } }),
      createPhoto({ shape: { kind: 'star', points: 5, inner: 0.5 } }),
      createShape({ fill: { kind: 'linear', angle: 90, from: '#000000', to: '#ffffff80' } }),
      createText({ stroke: { width: 2, color: '#ff0000' } })
    ]
  });

function problem(value: unknown): DocError {
  try {
    parseDoc(value);
  } catch (error) {
    if (error instanceof DocError) return error;
    throw error;
  }
  throw new Error('accepted');
}

describe('parseDoc', () => {
  test('accepts what create makes, also after JSON', () => {
    const doc = full();
    expect(parseDoc(JSON.parse(JSON.stringify(doc)))).toEqual(doc);
  });

  test.each([
    ['a wrong type', { width: '100' }, 'width'],
    ['a negative design size', { height: -100 }, 'height'],
    ['a newer version', { version: 2 }, 'version'],
    ['an unknown design shape', { shape: { kind: 'blob' } }, 'shape.kind']
  ])('rejects %s and names the field', (_, change, field) => {
    const error = problem({ ...createDoc(), ...change });
    expect(error.field).toBe(field);
    expect(error.message).toContain(field);
  });

  test.each([
    ['a negative item size', { w: -5 }, 'items.0.w'],
    ['an unknown item kind', { kind: 'video' }, 'items.0.kind'],
    ['a wrong item type', { visible: 'yes' }, 'items.0.visible'],
    ['a rotation out of range', { rotation: -180 }, 'items.0.rotation']
  ])('rejects %s and names the field', (_, change, field) => {
    const doc = { ...createDoc(), items: [{ ...createShape(), ...change }] };
    expect(problem(doc).field).toBe(field);
  });

  test('rejects two items with one id', () => {
    const doc = createDoc({ items: [createShape({ id: 'a' }), createText({ id: 'a' })] });
    expect(problem(doc).field).toBe('items.1.id');
  });

  test.each([1.5, Infinity])('does not take version %s for a newer one', (version) => {
    expect(problem({ ...createDoc(), version }).message).not.toMatch(/newer version/);
  });

  test('cuts a long name', () => {
    const doc = createDoc({ items: [createShape({ name: 'x'.repeat(500) })] });
    expect(parseDoc(doc).items[0]!.name).toBe('x'.repeat(120));
  });

  test('refuses an empty cell id', () => {
    const doc = createDoc({ items: [createPhoto({ cell: '' })] });
    expect(problem(doc).field).toBe('items.0.cell');
  });

  test('says that a newer design needs a newer app', () => {
    expect(problem({ ...createDoc(), version: 2 }).message).toMatch(/newer version/);
  });

  test.each([null, 'text', 5])('rejects %j', (value) => {
    expect(() => parseDoc(value)).toThrow(DocError);
  });
});

describe('create', () => {
  test('a square or circle locks the ratio', () => {
    expect(createDoc().lockRatio).toBe(true);
    expect(createDoc({ shape: { kind: 'ellipse' } }).lockRatio).toBe(true);
    expect(createDoc({ height: 500 }).lockRatio).toBe(false);
    expect(createDoc({ shape: { kind: 'heart' } }).lockRatio).toBe(false);
  });

  test('only a rectangle starts with a white background', () => {
    expect(createDoc().background).toEqual({ kind: 'solid', color: '#ffffff' });
    expect(createDoc({ shape: { kind: 'ellipse' } }).background).toEqual({ kind: 'none' });
  });

  test('an option that is undefined keeps the default', () => {
    expect(createDoc({ height: undefined }).height).toBe(1080);
    expect(createShape({ name: undefined }).name).toBe('Shape');
  });

  test('small text is still at least 4 high', () => {
    expect(createText({ size: 4, lineHeight: 0.9 }).h).toBe(4);
  });

  test('every item gets its own id', () => {
    expect(createPhoto().id).not.toBe(createPhoto().id);
  });
});
