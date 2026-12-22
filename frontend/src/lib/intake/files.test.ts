import { describe, expect, it } from 'vitest';
import { checkPhoto, MAX_PHOTO_BYTES, namePasted, pastedName } from './files.ts';

/** A file of a given size, without the memory for it. */
function file(name: string, type: string, size = 10): File {
  const made = new File([], name, { type });
  Object.defineProperty(made, 'size', { value: size });
  return made;
}

describe('checkPhoto', () => {
  it('accepts JPEG, PNG and WebP up to 25 MB', () => {
    for (const type of ['image/jpeg', 'image/png', 'image/webp']) {
      expect(checkPhoto(file('a', type, MAX_PHOTO_BYTES))).toBeNull();
    }
  });

  it('refuses a photo over 25 MB', () => {
    expect(checkPhoto(file('a.jpg', 'image/jpeg', 30 * 1024 * 1024))).toContain('25 MB');
  });

  it('refuses other types, whatever their size', () => {
    expect(checkPhoto(file('a.pdf', 'application/pdf'))).toContain('JPEG, PNG or WebP');
    expect(checkPhoto(file('a.pdf', 'application/pdf', 30 * 1024 * 1024))).toContain('JPEG');
    expect(checkPhoto(file('a.gif', 'image/gif'))).not.toBeNull();
  });

  it('refuses an empty file', () => {
    expect(checkPhoto(file('a.png', 'image/png', 0))).toContain('empty');
  });

  it('goes by the name when the type is unknown', () => {
    expect(checkPhoto(file('a.WEBP', ''))).toBeNull();
    expect(checkPhoto(file('a.heic', ''))).not.toBeNull();
  });
});

describe('names of pasted pictures', () => {
  const date = new Date(2026, 0, 5, 9, 7);

  it('holds the local date and time', () => {
    expect(pastedName(date)).toBe('Pasted photo 2026-01-05 09.07');
  });

  it('replaces the name the browser makes up', () => {
    const named = namePasted(file('image.png', 'image/png'), date);
    expect(named.name).toBe('Pasted photo 2026-01-05 09.07.png');
    expect(named.type).toBe('image/png');
    expect(namePasted(new Blob([], { type: 'image/jpeg' }), date).name).toMatch(/09\.07\.jpg$/);
  });

  it('keeps the name of a copied file', () => {
    expect(namePasted(file('holiday.png', 'image/png'), date).name).toBe('holiday.png');
  });
});
