import { afterEach, describe, expect, it, vi } from 'vitest';
import { canReadClipboard, readClipboard, readClipboardItems } from './clipboard.ts';

function paste(files: File[], html = '', target: object | null = null) {
  const clipboardData = { files, getData: (type: string) => (type === 'text/html' ? html : '') };
  return readClipboard({ clipboardData, target } as unknown as ClipboardEvent);
}

describe('readClipboard', () => {
  it('takes the files, and not the HTML beside them', () => {
    const file = new File(['x'], 'image.png', { type: 'image/png' });
    const { files, problem } = paste([file], '<img src="https://example.com/a.png">');
    expect(files).toHaveLength(1);
    expect(files[0]!.name).toMatch(/^Pasted photo .*\.png$/);
    expect(problem).toBeNull();
  });

  it('decodes a data URL in HTML', async () => {
    const { files } = paste([], `<p><img alt="a" src='data:image/png;base64,aGk='></p>`);
    expect(files[0]!.type).toBe('image/png');
    expect(await files[0]!.text()).toBe('hi');
  });

  it('says why a web address is not enough', () => {
    const { files, problem } = paste([], '<img data-src="x" src="https://example.com/a.png">');
    expect(files).toHaveLength(0);
    expect(problem).toBe('This site does not share the photo itself. Save it and add the file.');
  });

  it('leaves text alone', () => {
    expect(paste([], '<b>hello</b>')).toEqual({ files: [], problem: null });
    const field = { tagName: 'INPUT' };
    expect(paste([], '<img src="https://a/b.png">', field).problem).toBeNull();
  });
});

describe('readClipboardItems', () => {
  afterEach(() => vi.unstubAllGlobals());

  const clipboard = (read: () => Promise<unknown[]>) =>
    vi.stubGlobal('navigator', { clipboard: { read } });
  const item = (...types: string[]) => ({
    types,
    getType: async (type: string) => new Blob(['x'], { type })
  });

  it('takes the type that can be uploaded', async () => {
    clipboard(async () => [item('image/gif', 'image/png')]);
    expect(canReadClipboard()).toBe(true);
    const { files, problem } = await readClipboardItems();
    expect(files.map((file) => file.type)).toEqual(['image/png']);
    expect(problem).toBeNull();
  });

  it('says when there is no photo', async () => {
    clipboard(async () => [item('text/plain')]);
    expect((await readClipboardItems()).problem).toContain('no photo');
  });

  it('blames the permission only when it was refused', async () => {
    clipboard(() => Promise.reject(new DOMException('No.', 'NotAllowedError')));
    expect((await readClipboardItems()).problem).toContain('Allow it');
    clipboard(() => Promise.reject(new Error('Broken.')));
    expect((await readClipboardItems()).problem).not.toContain('Allow it');
  });
});
