// An area that photos can be dropped on: `<div {@attach dropTarget(add)}>`.

import type { Attachment } from 'svelte/attachments';
import './drop.css';

/** What the page itself lets you drag has a kind of data that starts with this. */
export const OWN_DATA = 'application/x-photo-editor-';

/**
 * `ondrop` gets the files, and the event to tell where they were dropped. With a `type` the area takes
 * something of the page itself instead, dragged with that kind of data, and there are no files.
 */
export function dropTarget(
  ondrop: (files: File[], event: DragEvent) => void,
  type = 'Files'
): Attachment<HTMLElement> {
  function isWanted({ dataTransfer }: DragEvent) {
    const types = dataTransfer?.types ?? [];
    // Some browsers add a file when a picture of the page is dragged. That one is not from outside.
    if (type === 'Files' && types.some((kind) => kind.startsWith(OWN_DATA))) return false;
    return types.includes(type);
  }

  return (node) => {
    const highlight = (on: boolean) => node.toggleAttribute('data-dropping', on);

    // Both `dragenter` and `dragover` must be cancelled for the drop to be allowed.
    function over(event: DragEvent) {
      if (!isWanted(event)) return;
      event.preventDefault();
      event.dataTransfer!.dropEffect = 'copy';
      highlight(true);
    }

    function leave(event: DragEvent) {
      // Moving from one child to another is not leaving.
      if (!node.contains(event.relatedTarget as Node | null)) highlight(false);
    }

    function drop(event: DragEvent) {
      highlight(false);
      if (!isWanted(event)) return;
      event.preventDefault();
      const files = type === 'Files' ? Array.from(event.dataTransfer!.files) : [];
      if (type !== 'Files' || files.length > 0) ondrop(files, event);
    }

    node.addEventListener('dragenter', over);
    node.addEventListener('dragover', over);
    node.addEventListener('dragleave', leave);
    node.addEventListener('drop', drop);
    return () => {
      node.removeEventListener('dragenter', over);
      node.removeEventListener('dragover', over);
      node.removeEventListener('dragleave', leave);
      node.removeEventListener('drop', drop);
      highlight(false);
    };
  };
}
