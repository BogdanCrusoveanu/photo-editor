import { describe, expect, it } from 'vitest';
import { nameFor, sourceSize } from './files.ts';

describe('files', () => {
  it('names a picture after its file, or after the time it was pasted', () => {
    expect(nameFor('Holiday.in.Rome.jpg')).toBe('Holiday.in.Rome');
    expect(nameFor('Pasted photo 2026-12-22 10.15.png')).toBe('PNG 2026-12-22 10.15');
  });

  it('scales down what is longer than 4096 px', () => {
    expect(sourceSize(8000, 4000)).toEqual({ width: 4096, height: 2048 });
    expect(sourceSize(100, 4096)).toEqual({ width: 100, height: 4096 });
  });
});
