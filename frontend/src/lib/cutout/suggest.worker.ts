// Looks for what could be cut out, away from the page.

import { look, suggest, type Found } from './suggest.ts';
import type { ScanReply, ScanRequest } from './scanner.ts';

const worker = self as unknown as {
  onmessage: (event: MessageEvent<ScanRequest>) => void;
  postMessage(reply: ScanReply, transfer?: Transferable[]): void;
};

worker.onmessage = ({ data: request }) => {
  try {
    if ('image' in request) {
      const found: Found | null = look(request.image);
      worker.postMessage({ found }, found?.mask ? [found.mask.buffer] : []);
    } else {
      const { mask, width, height } = request;
      const analysis = suggest(mask, width, height);
      worker.postMessage({ found: { mask, analysis } }, [mask.buffer]);
    }
  } catch {
    worker.postMessage({ failed: true });
  }
};
