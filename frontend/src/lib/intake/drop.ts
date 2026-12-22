// An area that photos can be dropped on: `<div {@attach dropTarget(add)}>`.

import type { Attachment } from 'svelte/attachments';
import './drop.css';

/** Whether files are being dragged, not text or a part of the page. */
function carriesFiles(event: DragEvent): boolean {
  return event.dataTransfer?.types.includes('Files') ?? false;
}

export function dropTarget(onfiles: (files: File[]) => void): Attachment<HTMLElement> {
  return (node) => {
    const highlight = (on: boolean) => node.toggleAttribute('data-dropping', on);

    // Both `dragenter` and `dragover` must be cancelled for the drop to be allowed.
    function over(event: DragEvent) {
      if (!carriesFiles(event)) return;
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
      if (!carriesFiles(event)) return;
      event.preventDefault();
      const files = Array.from(event.dataTransfer!.files);
      if (files.length > 0) onfiles(files);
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
